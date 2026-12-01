// The hourly maintenance of invitations and the Vault rewrap of held briefs (plan 06-11, INV-03,
// UI-SPEC D77, research decisions P8 and P9, threats T-06-51 to T-06-53 and T-06-55): an invitation
// past its time is aligned to « expired » and its bytes erased within the hour, closed rows lose any
// bytes left, rows are deleted seven days after their validity, reports after ninety days, the
// suppression list is never touched, every statement is bounded and isolated, and a master-key
// rotation moves the wrap of every held brief without ever leaving a row without a usable wrap.
// The job runs through the scheduled handler of the Worker, as in production.
import {
  createExecutionContext,
  waitOnExecutionContext,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { readAccepted } from "../src/core/messages.ts";
import { RETENTION_BATCH } from "../src/core/retention.ts";
import worker from "../src/index.ts";
import { rewrapPending } from "../src/vault/rewrap.ts";
import { type KeyWrap, open, parseKeyring } from "../src/vault/vault.ts";
import { captureConsole } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  countRows,
} from "./helpers/phase3.ts";
import { readerPair, seedAcceptedMessage } from "./helpers/phase4.ts";
import {
  ageAccount,
  type BriefInvitationRow,
  claimByTool,
  invitationRow,
  inviteByTool,
  plainAccount,
  seedClaimedInvitation,
  seedInvitation,
} from "./helpers/phase6.ts";
import { freshEmail, post } from "./helpers/signin.ts";

const DAY = 24 * 3600 * 1000;
const T1_KEY = (JSON.parse(env.VAULT_KEYRING) as { keys: { t1: string } }).keys
  .t1;

function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

const T2_KEY = newKey();

function ringJson(current: string, keys: Record<string, string>): string {
  return JSON.stringify({ current, keys });
}

const ROTATED = ringJson("t2", { t1: T1_KEY, t2: T2_KEY });

afterEach(async () => {
  vi.restoreAllMocks();
  // Every test starts from an empty invitation store: the rows hold fake bytes that no later test
  // wants to count.
  await env.DB.batch([
    env.DB.prepare("DELETE FROM brief_invitation"),
    env.DB.prepare("DELETE FROM invitation_report"),
    env.DB.prepare("DELETE FROM invitation_suppression"),
  ]);
});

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

type Line = Record<string, unknown>;

async function runCaptured(
  bindings: Record<string, unknown> = {},
): Promise<{ lines: Line[]; text: string }> {
  const capture = captureConsole();
  try {
    await runScheduled(bindings);
    return {
      lines: capture.lines.map((line) => JSON.parse(line) as Line),
      text: capture.text(),
    };
  } finally {
    capture.restore();
  }
}

function eventsOf(lines: Line[], event: string): Line[] {
  return lines.filter((line) => line.event === event);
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

// An invitation row of the wanted state with fake bytes in it (the job never opens them), written
// straight to D1. Test-only.
async function held(
  senderId: string,
  state: string,
  options: {
    expiresAt: number;
    bytes?: boolean;
    claimer?: { id: string };
    wrapRef?: string;
  },
): Promise<string> {
  const common = {
    senderId,
    createdAt: options.expiresAt - 14 * DAY,
    expiresAt: options.expiresAt,
  };
  const created =
    state === "claimed" && options.claimer
      ? await seedClaimedInvitation({
          ...common,
          inviteeId: options.claimer.id,
        })
      : await seedInvitation({ ...common, state });
  if (options.bytes !== false) {
    await env.DB.prepare(
      `UPDATE brief_invitation
          SET ciphertext = ?2, wrap = ?3, wrap_ref = ?4
        WHERE id = ?1`,
    )
      .bind(
        created.id,
        new TextEncoder().encode(`RETENTION-BYTES-${created.id}`),
        new Uint8Array([9, 9, 9]),
        options.wrapRef ?? "kms:fake",
      )
      .run();
  }
  return created.id;
}

function erased(row: BriefInvitationRow | null): boolean {
  return (
    row !== null &&
    row.ciphertext === null &&
    row.wrap === null &&
    row.wrap_ref === null
  );
}

async function insertReport(senderId: string, ageMs: number): Promise<string> {
  const id = crypto.randomUUID().replaceAll("-", "");
  await env.DB.prepare(
    `INSERT INTO invitation_report (invitation_id, sender_id, reason, created_at)
     VALUES (?1, ?2, 'spam', ?3)`,
  )
    .bind(id, senderId, Date.now() - ageMs)
    .run();
  return id;
}

describe("the hourly invitation maintenance", { timeout: 120_000 }, () => {
  let sender: { id: string };
  let claimer: { id: string };

  beforeAll(async () => {
    sender = await plainAccount("invret-sender");
    claimer = await plainAccount("invret-claimer");
  });

  it("expires and erases what ran out, erases leftover bytes of closed rows, purges and keeps the suppression list", async () => {
    const now = Date.now();
    const e1 = await held(sender.id, "pending", { expiresAt: now - 60_000 });
    const e2 = await held(sender.id, "claimed", {
      expiresAt: now - 60_000,
      claimer,
    });
    const p1 = await held(sender.id, "pending", { expiresAt: now + DAY });
    const x1 = await held(sender.id, "declined", {
      expiresAt: now - 8 * DAY,
    });
    const x2 = await held(sender.id, "revoked", { expiresAt: now - 8 * DAY });
    const x3 = await held(sender.id, "confirmed", {
      expiresAt: now - 8 * DAY,
      bytes: false,
    });
    const s1 = await held(sender.id, "revoked", { expiresAt: now + 5 * DAY });
    const g1 = await held(sender.id, "pending", { expiresAt: now - 8 * DAY });
    const r89 = await insertReport(sender.id, 89 * DAY);
    const r91 = await insertReport(sender.id, 91 * DAY);
    const suppressed = "ab".repeat(32);
    await env.DB.prepare(
      "INSERT INTO invitation_suppression (invitee_hmac, created_at) VALUES (?1, ?2)",
    )
      .bind(suppressed, now - 400 * DAY)
      .run();
    const requestOfE2 = (await invitationRow(e2))?.request_id ?? "";
    expect(requestOfE2).not.toBe("");

    const { lines, text } = await runCaptured();

    // Past its time: expired, and nothing of the brief is left.
    for (const id of [e1, e2]) {
      const row = await invitationRow(id);
      expect(row?.state, id).toBe("expired");
      expect(erased(row), id).toBe(true);
      expect(row?.erased_at, id).not.toBeNull();
      expect(row?.resolved_at, id).not.toBeNull();
    }
    // The request born from the claim is expired by the phase-5 step of the same run.
    expect(
      (
        await env.DB.prepare(
          "SELECT state FROM contact_invitation WHERE id = ?1",
        )
          .bind(requestOfE2)
          .first<{ state: string }>()
      )?.state,
    ).toBe("expired");
    // Not yet expired: untouched, bytes included.
    const kept = await invitationRow(p1);
    expect(kept?.state).toBe("pending");
    expect(kept?.ciphertext).not.toBeNull();
    // Closed rows lose leftover bytes and stay until their purge date.
    const left = await invitationRow(s1);
    expect(left?.state).toBe("revoked");
    expect(erased(left)).toBe(true);
    // Seven days past the validity, whatever the state: the row is gone.
    for (const id of [x1, x2, x3, g1]) {
      expect(await invitationRow(id), id).toBeNull();
    }
    // Reports: ninety days, and the suppression list is never touched.
    expect(
      await countRows("invitation_report", "invitation_id = ?1", [r91]),
    ).toBe(0);
    expect(
      await countRows("invitation_report", "invitation_id = ?1", [r89]),
    ).toBe(1);
    expect(
      await countRows("invitation_suppression", "invitee_hmac = ?1", [
        suppressed,
      ]),
    ).toBe(1);
    // One line, integer counts only.
    expect(eventsOf(lines, "invitation_maintenance")).toEqual([
      {
        event: "invitation_maintenance",
        expiredInvitations: 3,
        erasedInvitations: 3,
        purgedInvitations: 4,
        purgedReports: 1,
      },
    ]);
    for (const id of [e1, e2, p1, x1, x2, x3, s1, g1, r89, r91]) {
      expect(text.includes(id), id).toBe(false);
    }
    expect(text.includes("RETENTION-BYTES")).toBe(false);
  });

  it("handles at most one batch per statement and run, and the next run continues", async () => {
    const now = Date.now();
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${RETENTION_BATCH + 10})
       INSERT INTO brief_invitation
         (id, sender_id, message_id, token_hash, code_hash, state, content_sha256, size_chars,
          size_bytes, canon_v, ciphertext, wrap_ref, wrap, created_at, expires_at)
       SELECT lower(hex(randomblob(16))), ?1, 'msg_' || substr(lower(hex(randomblob(16))), 1, 22),
              lower(hex(randomblob(32))), lower(hex(randomblob(32))), 'pending',
              lower(hex(randomblob(32))), 10, 10, 1, randomblob(8), 'kms:fake', randomblob(8),
              ?2, ?3
         FROM n`,
    )
      .bind(sender.id, now - 15 * DAY, now - 1000)
      .run();
    const first = await runCaptured();
    expect(eventsOf(first.lines, "invitation_maintenance")).toEqual([
      expect.objectContaining({ expiredInvitations: RETENTION_BATCH }),
    ]);
    expect(await countRows("brief_invitation", "state = 'pending'")).toBe(10);
    const second = await runCaptured();
    expect(eventsOf(second.lines, "invitation_maintenance")).toEqual([
      expect.objectContaining({ expiredInvitations: 10 }),
    ]);
    expect(await countRows("brief_invitation", "state = 'pending'")).toBe(0);
    expect(await countRows("brief_invitation", "ciphertext IS NOT NULL")).toBe(
      0,
    );
  });

  it("does not stop the phase-5 steps nor the Vault maintenance when an invitation statement fails", async () => {
    const { a, b } = await readerPair("invret-iso");
    const refused = await seedAcceptedMessage(a.id, b.id, {
      title: "t",
      body: "Corps",
      state: "refused",
    });
    const accepted = await seedAcceptedMessage(a.id, b.id, {
      title: "t",
      body: "Corps",
      state: "accepted",
    });
    const now = Date.now();
    const overdue = await held(sender.id, "pending", {
      expiresAt: now - 60_000,
    });
    const { lines, text } = await runCaptured({
      DB: failingOn(/brief_invitation|invitation_report/),
      VAULT_KEYRING: ROTATED,
    });
    // The phase-5 purge ran: the refused message lost its bytes.
    expect(
      (
        await env.DB.prepare("SELECT ciphertext FROM message WHERE id = ?1")
          .bind(refused)
          .first<{ ciphertext: unknown }>()
      )?.ciphertext,
    ).toBeNull();
    // (The push maintenance logs a purge line of its own: the message purge is the one with counts of
    // messages.)
    expect(
      eventsOf(lines, "purge").filter((line) => "purgedMessages" in line),
    ).toHaveLength(1);
    // The Vault rewrapped the wrap of the accepted message.
    expect(
      (
        await env.DB.prepare(
          "SELECT key_ref FROM message_key WHERE message_id = ?1",
        )
          .bind(accepted)
          .first<{ key_ref: string }>()
      )?.key_ref,
    ).toBe("t2");
    // The invitation step reported its failure without any count, and says it was partial; the
    // wraps it could not look at keep the removal of the old key blocked (remaining is not zero).
    expect(eventsOf(lines, "invitation_maintenance")).toEqual([
      {
        event: "invitation_maintenance",
        expiredInvitations: 0,
        erasedInvitations: 0,
        purgedInvitations: 0,
        purgedReports: 0,
        purgeOutcome: "partial",
      },
    ]);
    const vault = eventsOf(lines, "vault_rewrap")[0];
    expect(vault?.remaining).toBeGreaterThanOrEqual(1);
    expect(text.includes("CANARY-BOOM-SQL")).toBe(false);
    // Nothing of the failed step was half done.
    expect((await invitationRow(overdue))?.state).toBe("pending");
    // The next run, with a working store, finishes the job.
    await runScheduled();
    expect((await invitationRow(overdue))?.state).toBe("expired");
  });
});

describe("key rotation and held invitation briefs", {
  timeout: 120_000,
}, () => {
  let alice: ClaudeAccount;

  beforeAll(async () => {
    alice = await accountWithClaude("invret-rot", "Alice Rotation");
    await ageAccount(alice.id);
  });

  function wrapOf(row: BriefInvitationRow | null): KeyWrap {
    if (row === null || row.wrap === null || row.wrap_ref === null) {
      throw new Error("the row holds no wrap");
    }
    return {
      kind: "kms",
      keyRef: row.wrap_ref,
      wrapped: new Uint8Array(row.wrap as ArrayBuffer),
    };
  }

  it("rewraps the wrap of every held brief, skips erased rows and unknown keys, and the released message stays readable under the new key alone", async () => {
    const canary = "KANARI-ROTATION-BRIEF";
    const claimed = await claimByTool(alice, { canary });
    const waiting = await inviteByTool(alice, freshEmail("rot-wait"), "AUTRE");
    const erasedId = await held(alice.id, "revoked", {
      expiresAt: Date.now() + DAY,
      bytes: false,
    });
    const orphanId = await held(alice.id, "pending", {
      expiresAt: Date.now() + DAY,
      wrapRef: "gone",
    });
    expect((await invitationRow(claimed.invitationId))?.wrap_ref).toBe("t1");
    expect((await invitationRow(waiting.invitationId))?.wrap_ref).toBe("t1");

    const { lines } = await runCaptured({ VAULT_KEYRING: ROTATED });

    // Held briefs: the wrap is under the new key, the ciphertext was not touched.
    for (const entry of [claimed, waiting]) {
      const row = await invitationRow(entry.invitationId);
      expect(row?.wrap_ref, entry.invitationId).toBe("t2");
      expect(row?.wrap, entry.invitationId).not.toBeNull();
      expect(row?.ciphertext, entry.invitationId).not.toBeNull();
    }
    // An erased row has nothing to rewrap and is left exactly as it was.
    const erasedRow = await invitationRow(erasedId);
    expect(erasedRow?.state).toBe("revoked");
    expect(erased(erasedRow)).toBe(true);
    // A wrap whose key is not in the ring is skipped, counted and never deleted.
    const orphan = await invitationRow(orphanId);
    expect(orphan?.wrap_ref).toBe("gone");
    expect(orphan?.wrap).not.toBeNull();
    expect(eventsOf(lines, "vault_rewrap")).toEqual([
      { event: "vault_rewrap", rewrapped: 2, remaining: 1, orphaned: 1 },
    ]);

    // The sender confirms: the release batch copies the new wrap, and the message opens with the
    // new key alone (the old one can be removed from the ring).
    const confirmed = await post(
      `/contacts/demandes/${claimed.requestId}/confirmer`,
      {},
      { cookie: alice.cookie },
    );
    expect(confirmed.status).toBe(303);
    const onlyT2 = await parseKeyring(ringJson("t2", { t2: T2_KEY }));
    const opened = await readAccepted(env.DB, onlyT2, claimed.messageId);
    expect(opened.ok).toBe(true);
    expect(JSON.stringify(opened).includes(canary)).toBe(true);
    // The old key alone no longer opens it.
    const onlyT1 = await parseKeyring(ringJson("t1", { t1: T1_KEY }));
    expect((await readAccepted(env.DB, onlyT1, claimed.messageId)).ok).toBe(
      false,
    );
    await vi.waitFor(async () =>
      expect(
        await countRows("message_key", "message_id = ?1", [claimed.messageId]),
      ).toBe(1),
    );
  });

  it("never leaves a row without a wrap: a failing update keeps the old wrap readable and the next run finishes", async () => {
    const waiting = await inviteByTool(alice, freshEmail("rot-flaky"), "FLAKY");
    const ringT2 = await parseKeyring(ROTATED);
    const failed = await rewrapPending(
      failingOn(/UPDATE brief_invitation\s+SET wrap/i),
      ringT2,
      10,
    );
    expect(failed.rewrapped).toBe(0);
    const before = await invitationRow(waiting.invitationId);
    expect(before?.wrap_ref).toBe("t1");
    expect(before?.wrap).not.toBeNull();
    const row = before as BriefInvitationRow;
    const ringT1 = await parseKeyring(ringJson("t1", { t1: T1_KEY }));
    // Whatever failed, the held brief still opens with the old key.
    await expect(
      open(
        ringT1,
        row.message_id,
        new Uint8Array(row.ciphertext as ArrayBuffer),
        [wrapOf(row)],
      ),
    ).resolves.toContain("FLAKY");
    const done = await rewrapPending(env.DB, ringT2, 10);
    expect(done.rewrapped).toBe(1);
    const after = await invitationRow(waiting.invitationId);
    expect(after?.wrap_ref).toBe("t2");
    const onlyT2 = await parseKeyring(ringJson("t2", { t2: T2_KEY }));
    await expect(
      open(
        onlyT2,
        row.message_id,
        new Uint8Array(row.ciphertext as ArrayBuffer),
        [wrapOf(after)],
      ),
    ).resolves.toContain("FLAKY");
    // A second run finds nothing to do.
    expect((await rewrapPending(env.DB, ringT2, 10)).rewrapped).toBe(0);
  });
});
