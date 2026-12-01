// The hourly run of phase 5 (plan 05-07, RECV-07, UI-SPEC D41, D43, D44, P32): messages past their
// validity are aligned to « expired », the bytes of every refused, expired or recalled message are
// destroyed within the hour, unconfirmed claimed requests past their invitation are closed, and
// the e-mails left in « pending » or « sending » are sent again. Each step is isolated from the
// others and bounded. What a page shows never depends on this run (see expiry-everywhere.test.ts).
// Phase-3, phase-4 and phase-5 helpers, unique e-mails, a fake Date where the Worker clock matters.
import {
  createExecutionContext,
  waitOnExecutionContext,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { notificationId, retryStuckNotifications } from "../src/core/notify.ts";
import { runEgressMaintenance } from "../src/core/policy/egress.ts";
import {
  expireUnconfirmedClaims,
  purgeClosedMessages,
  RETENTION_BATCH,
} from "../src/core/retention.ts";
import { testOutbox } from "../src/email/sender.ts";
import worker from "../src/index.ts";
import { LogEventSchema } from "../src/log.ts";
import { captureConsole } from "./helpers/oauth-flow.ts";
import { type ClaudeAccount, countRows } from "./helpers/phase3.ts";
import { person } from "./helpers/phase3-journey.ts";
import {
  readerPair,
  seedAcceptedMessage,
  tableSnapshot,
} from "./helpers/phase4.ts";
import {
  claim,
  forceNotificationPending,
  invitationFor,
  invitationRow,
  keyCount,
  messageRow,
  notificationState,
} from "./helpers/phase5.ts";

const MINUTE = 60 * 1000;
const DAY = 24 * 3600 * 1000;

let pair: { a: ClaudeAccount; b: ClaudeAccount };

beforeAll(async () => {
  pair = await readerPair("p5-ret");
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function seed(
  state: "delivered" | "accepted" | "read" | "refused",
  expiresAt: number,
): Promise<string> {
  return seedAcceptedMessage(pair.a.id, pair.b.id, {
    title: "t",
    body: "RET-BODY",
    state,
    expiresAt,
  });
}

// Runs the maintenance until a run finds nothing more to do, so that a test starts from a database
// with no backlog and counts only its own rows.
async function flush(now = Date.now()): Promise<void> {
  const capture = captureConsole();
  try {
    for (let i = 0; i < 5; i += 1) {
      capture.lines.length = 0;
      await runEgressMaintenance(env.DB, now);
      const event = purgeEvents(capture.lines)[0];
      if (
        !event ||
        (event.purgedMessages === 0 &&
          event.expiredMessages === 0 &&
          event.expiredRequests === 0)
      ) {
        return;
      }
    }
  } finally {
    capture.restore();
  }
}

interface PurgeEvent {
  event: string;
  purgedMessages?: number;
  expiredMessages?: number;
  expiredRequests?: number;
  purgeOutcome?: string;
  retriedNotifications?: number;
}

function purgeEvents(lines: string[]): PurgeEvent[] {
  return lines
    .map((line) => JSON.parse(line) as PurgeEvent)
    .filter((entry) => entry.event === "purge");
}

// A DB whose prepare() throws for the statements matching `pattern` (the text of the error carries
// a canary that must never reach a log). Every other member is the real one, bound to it.
function failingOn(pattern: RegExp): D1Database {
  return new Proxy(env.DB, {
    get(target, prop) {
      if (prop === "prepare") {
        return (sql: string) => {
          if (pattern.test(sql)) {
            throw new Error("CANARY-BOOM-SQL");
          }
          return target.prepare(sql);
        };
      }
      const value = Reflect.get(target, prop) as unknown;
      return typeof value === "function"
        ? (value as (...args: unknown[]) => unknown).bind(target)
        : value;
    },
  });
}

async function runScheduled(
  bindings: Record<string, unknown> = {},
): Promise<void> {
  const ctx = createExecutionContext();
  await worker.scheduled(
    {
      scheduledTime: Date.now(),
      cron: "17 * * * *",
      noRetry() {},
    } as ScheduledController,
    { ...env, ...bindings },
    ctx,
  );
  await waitOnExecutionContext(ctx);
}

async function insertNotification(row: {
  kind: string;
  refId: string;
  state: string;
  attempts?: number;
  createdAt: number;
  userId?: string;
  actorId?: string;
}): Promise<string> {
  const id = await notificationId(
    row.kind as Parameters<typeof notificationId>[0],
    row.refId,
  );
  await env.DB.prepare(
    `INSERT INTO notification (id, kind, ref_id, user_id, actor_id, state, attempts, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
  )
    .bind(
      id,
      row.kind,
      row.refId,
      row.userId ?? pair.b.id,
      row.actorId ?? pair.a.id,
      row.state,
      row.attempts ?? 0,
      row.createdAt,
    )
    .run();
  return id;
}

async function notificationRow(
  id: string,
): Promise<{ state: string; attempts: number } | null> {
  return env.DB.prepare(
    "SELECT state, attempts FROM notification WHERE id = ?1",
  )
    .bind(id)
    .first<{ state: string; attempts: number }>();
}

function mailsFor(address: string, key?: string) {
  return testOutbox().filter(
    (mail) =>
      mail.to === address && (key === undefined || mail.idempotencyKey === key),
  );
}

describe("the hourly alignment and erasure of messages", () => {
  it("aligns a delivered, an accepted and a read message past their validity, and destroys their bytes", async () => {
    await flush();
    const now = Date.now();
    const expiresAt = now - 1000;
    const ids = [
      await seed("delivered", expiresAt),
      await seed("accepted", expiresAt),
      await seed("read", expiresAt),
    ];
    for (const id of ids) {
      expect((await messageRow(id))?.ciphertext).not.toBeNull();
      expect(await keyCount(id)).toBe(1);
    }
    await runEgressMaintenance(env.DB, now);
    for (const id of ids) {
      const row = await messageRow(id);
      expect(row?.state).toBe("expired");
      expect(row?.expires_at).toBe(expiresAt);
      expect(row?.ciphertext).toBeNull();
      expect(row?.purged_at).toBe(now);
      expect(await keyCount(id)).toBe(0);
    }
  });

  it("does the same from the Worker's scheduled export, even when the Vault maintenance cannot run", async () => {
    await flush();
    const t0 = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(t0);
    const id = await seed("accepted", t0 - 1000);
    vi.setSystemTime(t0 + 5000);
    await runScheduled({ VAULT_KEYRING: "not a keyring" });
    const row = await messageRow(id);
    expect(row?.state).toBe("expired");
    expect(row?.ciphertext).toBeNull();
    expect(row?.purged_at).toBe(t0 + 5000);
    expect(await keyCount(id)).toBe(0);
  });

  it("erases a refused message and a recalled one that still holds bytes, and keeps their state", async () => {
    await flush();
    const now = Date.now();
    const refused = await seed("refused", now + 10 * DAY);
    const recalled = await seed("accepted", now + 10 * DAY);
    await env.DB.prepare(
      "UPDATE message SET state = 'recalled', recalled_at = ?2 WHERE id = ?1",
    )
      .bind(recalled, now - 5000)
      .run();
    expect((await messageRow(recalled))?.ciphertext).not.toBeNull();
    await runEgressMaintenance(env.DB, now);
    for (const [id, state] of [
      [refused, "refused"],
      [recalled, "recalled"],
    ] as const) {
      const row = await messageRow(id);
      expect(row?.state).toBe(state);
      expect(row?.ciphertext).toBeNull();
      expect(row?.purged_at).toBe(now);
      expect(await keyCount(id)).toBe(0);
    }
  });

  it("keeps the state, the bytes and the wraps of every message still within its validity", async () => {
    await flush();
    const now = Date.now();
    const ids = [
      await seed("delivered", now + 1000),
      await seed("accepted", now + 1000),
      await seed("read", now + 1000),
    ];
    const states = ["delivered", "accepted", "read"];
    await runEgressMaintenance(env.DB, now);
    for (const [index, id] of ids.entries()) {
      const row = await messageRow(id);
      expect(row?.state).toBe(states[index]);
      expect(row?.ciphertext).not.toBeNull();
      expect(row?.purged_at).toBeNull();
      expect(await keyCount(id)).toBe(1);
    }
    // One millisecond later the last of them is past its validity.
    await runEgressMaintenance(env.DB, now + 1000);
    for (const id of ids) {
      expect((await messageRow(id))?.state).toBe("expired");
      expect((await messageRow(id))?.ciphertext).toBeNull();
    }
  });

  it("suppresses the pending arrival e-mail of a message that closed", async () => {
    await flush();
    const now = Date.now();
    const id = await seed("delivered", now - 1000);
    const ntf = await insertNotification({
      kind: "message_received",
      refId: id,
      state: "pending",
      createdAt: now - 1000,
    });
    await runEgressMaintenance(env.DB, now);
    expect((await notificationRow(ntf))?.state).toBe("suppressed");
  });
});

describe("the hourly closing of unconfirmed requests", () => {
  it("expires every claimed request past its invitation, silenced or not, and suppresses its pending e-mail", async () => {
    await flush();
    const now = Date.now();
    const i1 = await person("p5-ret-i1", "Inviteur Un");
    const i2 = await person("p5-ret-i2", "Inviteur Deux");
    const i3 = await person("p5-ret-i3", "Inviteur Trois");
    const i4 = await person("p5-ret-i4", "Inviteur Quatre");
    const c1 = await person("p5-ret-c1", "Claimer Un");
    const c2 = await person("p5-ret-c2", "Claimer Deux");
    const c4 = await person("p5-ret-c4", "Claimer Quatre");

    const normal = await invitationFor(i1);
    expect((await claim(c1, normal.path)).status).toBe(303);
    const silenced = await invitationFor(i2);
    expect((await claim(c2, silenced.path)).status).toBe(303);
    const open = await invitationFor(i3);
    const fresh = await invitationFor(i4);
    expect((await claim(c4, fresh.path)).status).toBe(303);

    // The mailer of the claim has finished: put the row back to « pending » (its state between the
    // claim and the dispatch), so that the run is seen to suppress it.
    await vi.waitFor(async () =>
      expect(await notificationState("contact_request", normal.id)).toBe(
        "sent",
      ),
    );
    await forceNotificationPending("contact_request", normal.id);
    await env.DB.prepare(
      "UPDATE contact_invitation SET silenced_at = claimed_at WHERE id = ?1",
    )
      .bind(silenced.id)
      .run();
    await env.DB.prepare(
      "UPDATE contact_invitation SET expires_at = ?2 WHERE id IN (?1, ?3, ?4)",
    )
      .bind(normal.id, now - 1000, silenced.id, open.id)
      .run();
    const openBefore = await invitationRow(open.id);
    const freshBefore = await invitationRow(fresh.id);

    await runEgressMaintenance(env.DB, now);

    for (const link of [normal, silenced]) {
      const row = await invitationRow(link.id);
      expect(row?.state).toBe("expired");
      expect(row?.resolved_at).toBe(now);
    }
    expect(await notificationState("contact_request", normal.id)).toBe(
      "suppressed",
    );
    // An open link and a claim still within its validity are left exactly as they were.
    expect(await invitationRow(open.id)).toEqual(openBefore);
    expect(openBefore?.state).toBe("open");
    expect(await invitationRow(fresh.id)).toEqual(freshBefore);
    expect(freshBefore?.state).toBe("claimed");
  });

  it("exposes the two steps on their own, with counts", async () => {
    await flush();
    const now = Date.now();
    expect(await expireUnconfirmedClaims(env.DB, now)).toEqual({
      expiredRequests: 0,
    });
    expect(await purgeClosedMessages(env.DB, now)).toEqual({
      expired: 0,
      purged: 0,
    });
  });
});

describe("bounds, isolation and logs", () => {
  it("processes at most 500 rows per statement and per run", async () => {
    await flush();
    const now = Date.now();
    try {
      await env.DB.prepare(
        `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 501)
         INSERT INTO message (id, sender_id, recipient_id, idem_key, state, content_sha256,
                size_chars, size_bytes, canon_v, ciphertext, created_at, expires_at)
         SELECT 'msg_bound' || printf('%017d', i), ?1, ?2, 'ret501-' || i, 'delivered',
                printf('%064d', i), 1, 1, 1, zeroblob(8), ?3, ?4
           FROM n`,
      )
        .bind(pair.a.id, pair.b.id, now - 2000, now - 1000)
        .run();
      expect(RETENTION_BATCH).toBe(500);

      const capture = captureConsole();
      try {
        await runEgressMaintenance(env.DB, now);
        await runEgressMaintenance(env.DB, now);
        const events = purgeEvents(capture.lines);
        expect(events).toHaveLength(2);
        expect(events[0]).toMatchObject({
          expiredMessages: 500,
          purgedMessages: 500,
        });
        expect(events[1]).toMatchObject({
          expiredMessages: 1,
          purgedMessages: 1,
        });
      } finally {
        capture.restore();
      }
      expect(
        await countRows(
          "message",
          "idem_key LIKE 'ret501-%' AND state = 'expired'",
        ),
      ).toBe(501);
      expect(
        await countRows(
          "message",
          "idem_key LIKE 'ret501-%' AND ciphertext IS NOT NULL",
        ),
      ).toBe(0);
    } finally {
      await env.DB.prepare(
        "DELETE FROM message WHERE idem_key LIKE 'ret501-%'",
      ).run();
    }
  });

  it("logs one purge event per run, with integer counts and an enum only", async () => {
    await flush();
    const now = Date.now();
    const id = await seed("accepted", now - 1000);
    const capture = captureConsole();
    try {
      await runEgressMaintenance(env.DB, now);
      const lines = capture.lines.filter((line) => line.includes('"purge"'));
      expect(lines).toHaveLength(1);
      const parsed = LogEventSchema.parse(JSON.parse(lines[0] ?? "{}"));
      expect(Object.keys(parsed).sort()).toEqual([
        "event",
        "expiredMessages",
        "expiredRequests",
        "purgeOutcome",
        "purgedMessages",
      ]);
      expect(parsed).toMatchObject({
        event: "purge",
        expiredMessages: 1,
        purgedMessages: 1,
        expiredRequests: 0,
        purgeOutcome: "ok",
      });
      expect(capture.text()).not.toContain(id);
      expect(capture.text()).not.toContain("msg_");
      expect(capture.text()).not.toContain(pair.a.email);
      expect(capture.text()).not.toContain(pair.b.email);
    } finally {
      capture.restore();
    }
  });

  it("lets the other steps run when the message erasure fails, and logs the outcome without the error", async () => {
    await flush();
    const now = Date.now();
    const i = await person("p5-ret-fi", "Inviteur Echec");
    const c = await person("p5-ret-fc", "Claimer Echec");
    const link = await invitationFor(i);
    expect((await claim(c, link.path)).status).toBe(303);
    await env.DB.prepare(
      "UPDATE contact_invitation SET expires_at = ?2 WHERE id = ?1",
    )
      .bind(link.id, now - 1000)
      .run();
    const held = crypto.randomUUID().replaceAll("-", "");
    await env.DB.prepare(
      `INSERT INTO pending_send (id, user_id, recipient_id, recipient_contact_id, content_sha256,
              size_chars, ciphertext, wrap_ref, wrap, created_at, expires_at, status)
       VALUES (?1, ?2, ?3, 'ct_x', ?4, 1, zeroblob(8), 't1', zeroblob(8), ?5, ?6, 'pending')`,
    )
      .bind(
        held,
        pair.a.id,
        pair.b.id,
        "a".repeat(64),
        now - 3600_000,
        now - 1000,
      )
      .run();
    await env.DB.prepare(
      "INSERT INTO rate_bucket (key, window_start, count) VALUES ('ret-old', ?1, 1)",
    )
      .bind(now - 3 * DAY)
      .run();
    const msg = await seed("accepted", now - 1000);

    const capture = captureConsole();
    try {
      await runEgressMaintenance(failingOn(/SET ciphertext = NULL/), now);
      const events = purgeEvents(capture.lines);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        purgeOutcome: "partial",
        expiredRequests: 1,
      });
      expect(capture.text()).not.toContain("CANARY-BOOM");
    } finally {
      capture.restore();
    }
    expect((await invitationRow(link.id))?.state).toBe("expired");
    const pending = await env.DB.prepare(
      "SELECT status, ciphertext FROM pending_send WHERE id = ?1",
    )
      .bind(held)
      .first<{ status: string; ciphertext: unknown }>();
    expect(pending).toEqual({ status: "expired", ciphertext: null });
    expect(await countRows("rate_bucket", "key = 'ret-old'")).toBe(0);
    // The failed step changed nothing; the next run does it.
    expect((await messageRow(msg))?.ciphertext).not.toBeNull();
    await runEgressMaintenance(env.DB, now);
    expect((await messageRow(msg))?.ciphertext).toBeNull();
  });

  it("lets the message steps run when the earlier steps and the claim step fail", async () => {
    await flush();
    const now = Date.now();
    const msg = await seed("delivered", now - 1000);
    const capture = captureConsole();
    try {
      await runEgressMaintenance(
        failingOn(
          /UPDATE pending_send|DELETE FROM rate_bucket|UPDATE contact_invitation/,
        ),
        now,
      );
      expect(purgeEvents(capture.lines)[0]?.purgeOutcome).toBe("partial");
    } finally {
      capture.restore();
    }
    expect((await messageRow(msg))?.state).toBe("expired");
    expect((await messageRow(msg))?.ciphertext).toBeNull();
  });

  it("leaves the read window, the held sends and the quota buckets exactly as they were", async () => {
    await flush();
    const now = Date.now();
    const open = crypto.randomUUID().replaceAll("-", "");
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO read_taint (user_id, tainted_until, set_at, source_sender_id)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(user_id) DO UPDATE SET tainted_until = excluded.tainted_until`,
      ).bind(pair.b.id, now + 3600_000, now - 1000, pair.a.id),
      env.DB.prepare(
        `INSERT INTO pending_send (id, user_id, recipient_id, recipient_contact_id,
                content_sha256, size_chars, ciphertext, wrap_ref, wrap, created_at, expires_at,
                status)
         VALUES (?1, ?2, ?3, 'ct_x', ?4, 1, zeroblob(8), 't1', zeroblob(8), ?5, ?6, 'pending')`,
      ).bind(
        open,
        pair.b.id,
        pair.a.id,
        "b".repeat(64),
        now - 1000,
        now + 600_000,
      ),
      env.DB.prepare(
        "INSERT OR REPLACE INTO rate_bucket (key, window_start, count) VALUES ('ret-recent', ?1, 3)",
      ).bind(now - 1000),
    ]);
    await seed("accepted", now - 1000);
    await seed("refused", now + DAY);
    const tables = ["read_taint", "pending_send", "rate_bucket"];
    const before = await tableSnapshot(tables);
    await runEgressMaintenance(env.DB, now);
    expect(await tableSnapshot(tables)).toBe(before);
    expect((await tableSnapshot(["read_taint"])).includes(pair.b.id)).toBe(
      true,
    );
  });

  it("never deletes a message row: the id, the hash and the dates stay for idempotency and status", async () => {
    await flush();
    const now = Date.now();
    const id = await seed("accepted", now - 1000);
    const before = await messageRow(id);
    await runEgressMaintenance(env.DB, now);
    const after = await messageRow(id);
    expect(after).not.toBeNull();
    const kept = (row: typeof after) => ({
      id: row?.id,
      sender: row?.sender_id,
      recipient: row?.recipient_id,
      createdAt: row?.created_at,
      expiresAt: row?.expires_at,
      acceptedAt: row?.accepted_at,
    });
    expect(kept(after)).toEqual(kept(before));
  });
});

describe("the recovery of e-mails left behind", () => {
  it("sends again a pending arrival e-mail left for more than 5 minutes, once, with its idempotency key", async () => {
    const now = Date.now();
    const id = await seed("delivered", now + DAY);
    const ntf = await insertNotification({
      kind: "message_received",
      refId: id,
      state: "pending",
      createdAt: now - 6 * MINUTE,
    });
    const result = await retryStuckNotifications(env, now);
    expect(result.retried).toBeGreaterThanOrEqual(1);
    const mails = mailsFor(pair.b.email, ntf);
    expect(mails).toHaveLength(1);
    expect((await notificationRow(ntf))?.state).toBe("sent");
    // A second run finds nothing to send for it.
    await retryStuckNotifications(env, now);
    expect(mailsFor(pair.b.email, ntf)).toHaveLength(1);
  });

  it("resets a row left in « sending » with fewer than 3 attempts, and leaves one that tried 3 times", async () => {
    const now = Date.now();
    const a = await seed("delivered", now + DAY);
    const b = await seed("delivered", now + DAY);
    const stuck = await insertNotification({
      kind: "message_received",
      refId: a,
      state: "sending",
      attempts: 2,
      createdAt: now - 6 * MINUTE,
    });
    const exhausted = await insertNotification({
      kind: "message_received",
      refId: b,
      state: "sending",
      attempts: 3,
      createdAt: now - 6 * MINUTE,
    });
    await retryStuckNotifications(env, now);
    expect(await notificationRow(stuck)).toEqual({
      state: "sent",
      attempts: 3,
    });
    expect(mailsFor(pair.b.email, stuck)).toHaveLength(1);
    expect(await notificationRow(exhausted)).toEqual({
      state: "sending",
      attempts: 3,
    });
    expect(mailsFor(pair.b.email, exhausted)).toHaveLength(0);
  });

  it("suppresses the e-mail of a recalled message and of an expired one, and sends nothing", async () => {
    const now = Date.now();
    const recalled = await seed("delivered", now + DAY);
    await env.DB.prepare(
      "UPDATE message SET state = 'recalled', recalled_at = ?2, ciphertext = NULL, purged_at = ?2 WHERE id = ?1",
    )
      .bind(recalled, now - 2 * MINUTE)
      .run();
    const expired = await seed("delivered", now - 1000);
    const one = await insertNotification({
      kind: "message_received",
      refId: recalled,
      state: "pending",
      createdAt: now - 6 * MINUTE,
    });
    const two = await insertNotification({
      kind: "message_received",
      refId: expired,
      state: "sending",
      attempts: 1,
      createdAt: now - 6 * MINUTE,
    });
    await retryStuckNotifications(env, now);
    expect((await notificationRow(one))?.state).toBe("suppressed");
    expect((await notificationRow(two))?.state).toBe("suppressed");
    expect(mailsFor(pair.b.email, one)).toHaveLength(0);
    expect(mailsFor(pair.b.email, two)).toHaveLength(0);
  });

  it("leaves alone a row created less than 5 minutes ago", async () => {
    const now = Date.now();
    const id = await seed("delivered", now + DAY);
    const ntf = await insertNotification({
      kind: "message_received",
      refId: id,
      state: "pending",
      createdAt: now - MINUTE,
    });
    await retryStuckNotifications(env, now);
    expect(await notificationRow(ntf)).toEqual({
      state: "pending",
      attempts: 0,
    });
    expect(mailsFor(pair.b.email, ntf)).toHaveLength(0);
  });

  it("dispatches at most 20 per run, the oldest first", async () => {
    const now = Date.now();
    await env.DB.prepare(
      "UPDATE notification SET state = 'suppressed' WHERE state = 'pending' AND created_at < ?1",
    )
      .bind(now - 5 * MINUTE)
      .run();
    const ids: string[] = [];
    for (let i = 0; i < 25; i += 1) {
      ids.push(
        await insertNotification({
          kind: "contact_confirmed",
          refId: `ret-cap-${i}`,
          state: "pending",
          createdAt: now - 60 * MINUTE + i * 1000,
        }),
      );
    }
    const first = await retryStuckNotifications(env, now);
    expect(first.retried).toBe(20);
    for (const [index, id] of ids.entries()) {
      expect((await notificationRow(id))?.state).toBe(
        index < 20 ? "sent" : "pending",
      );
    }
    const second = await retryStuckNotifications(env, now);
    expect(second.retried).toBe(5);
    for (const id of ids) {
      expect((await notificationRow(id))?.state).toBe("sent");
    }
  });

  it("retries a contact request like an arrival e-mail, and suppresses one whose invitation is no longer claimed", async () => {
    const now = Date.now();
    const i1 = await person("p5-ret-ri1", "Inviteur Retry Un");
    const i2 = await person("p5-ret-ri2", "Inviteur Retry Deux");
    const c1 = await person("p5-ret-rc1", "Claimer Retry Un");
    const c2 = await person("p5-ret-rc2", "Claimer Retry Deux");
    const live = await invitationFor(i1);
    expect((await claim(c1, live.path)).status).toBe(303);
    const dead = await invitationFor(i2);
    expect((await claim(c2, dead.path)).status).toBe(303);
    await vi.waitFor(async () => {
      expect(await notificationState("contact_request", live.id)).toBe("sent");
      expect(await notificationState("contact_request", dead.id)).toBe("sent");
    });
    for (const link of [live, dead]) {
      await forceNotificationPending("contact_request", link.id);
      await env.DB.prepare(
        "UPDATE notification SET created_at = ?2 WHERE kind = 'contact_request' AND ref_id = ?1",
      )
        .bind(link.id, now - 6 * MINUTE)
        .run();
    }
    await env.DB.prepare(
      "UPDATE contact_invitation SET expires_at = ?2 WHERE id = ?1",
    )
      .bind(dead.id, now - 1000)
      .run();
    const outbox = testOutbox().length;
    await retryStuckNotifications(env, now);
    expect(await notificationState("contact_request", live.id)).toBe("sent");
    expect(await notificationState("contact_request", dead.id)).toBe(
      "suppressed",
    );
    expect(testOutbox().length).toBe(outbox + 1);
    expect(testOutbox().at(-1)?.to).toBe(i1.email);
  });

  it("runs from the scheduled export next to the other maintenance, each job isolated from the others", async () => {
    const t0 = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(t0);
    const sent = await seed("delivered", t0 + DAY);
    const ntf = await insertNotification({
      kind: "message_received",
      refId: sent,
      state: "pending",
      createdAt: t0 - 6 * MINUTE,
    });
    const closing = await seed("accepted", t0 - 1000);

    // The retry cannot run: the erasure and the claim closing still do.
    const capture = captureConsole();
    try {
      await runScheduled({
        VAULT_KEYRING: "not a keyring",
        DB: failingOn(/ORDER BY created_at/),
      });
      expect((await messageRow(closing))?.ciphertext).toBeNull();
      expect(await notificationState("message_received", sent)).toBe("pending");
      expect(capture.text()).not.toContain("CANARY-BOOM");
    } finally {
      capture.restore();
    }

    // The erasure cannot run: the retry still does.
    const closing2 = await seed("accepted", t0 - 1000);
    await runScheduled({ DB: failingOn(/SET ciphertext = NULL/) });
    expect((await messageRow(closing2))?.ciphertext).not.toBeNull();
    expect((await notificationRow(ntf))?.state).toBe("sent");
    expect(mailsFor(pair.b.email, ntf)).toHaveLength(1);
  });

  it("logs the retry as one purge event with a count only", async () => {
    const now = Date.now();
    const id = await seed("delivered", now + DAY);
    await insertNotification({
      kind: "message_received",
      refId: id,
      state: "pending",
      createdAt: now - 6 * MINUTE,
    });
    const capture = captureConsole();
    try {
      await retryStuckNotifications(env, now);
      const events = purgeEvents(capture.lines);
      expect(events).toHaveLength(1);
      expect(Object.keys(events[0] ?? {}).sort()).toEqual([
        "event",
        "retriedNotifications",
      ]);
      expect(events[0]?.retriedNotifications).toBeGreaterThanOrEqual(1);
      expect(capture.text()).not.toContain(pair.b.email);
      expect(capture.text()).not.toContain("ntf_");
    } finally {
      capture.restore();
    }
  });
});

describe("what is left once the hourly run has passed", () => {
  it("holds no ciphertext and no wrap for any refused, expired or recalled message", async () => {
    await flush(Date.now() + 40 * DAY);
    expect(
      await countRows(
        "message",
        "state IN ('refused', 'expired', 'recalled') AND ciphertext IS NOT NULL",
      ),
    ).toBe(0);
    expect(
      await countRows(
        "message_key",
        "message_id IN (SELECT id FROM message WHERE state IN ('refused', 'expired', 'recalled'))",
      ),
    ).toBe(0);
    expect(
      await countRows("message", "state = 'expired' AND purged_at IS NULL"),
    ).toBe(0);
  });
});
