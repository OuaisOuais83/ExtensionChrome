// The invitation caps (plan 06-07, INV-04, T-06-31, T-06-32): the rolling daily cap, the young
// account cap, the open-invitation cap, the per-invitee cap with its inert rows, the global
// breaker and the report-driven suspension, every one decided inside the INSERT of the creation
// batch so that concurrent calls can never create more than the cap. A fake Date moves across
// hours and days; tools are called in-process (no token to refresh); rows are seeded through
// direct SQL where a test needs volume. Expected texts are built from INVITE_LIMITS.
import { env } from "cloudflare:workers";
import {
  briefDigest,
  CANON_VERSION,
  canonicalBriefMarkdown,
} from "@relay/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { INVITE_LIMITS } from "../src/core/invite/config.ts";
import { createInvitation } from "../src/core/invite/create.ts";
import { addressHmac, inviteKeys } from "../src/core/invite/crypto.ts";
import { LIMITS, windowStart } from "../src/core/policy/limits.ts";
import {
  invitationCapText,
  invitationServiceLimitText,
} from "../src/read/invite-text.ts";
import { capText, isoUtc } from "../src/read/model-text.ts";
import { keyringFromEnv } from "../src/vault/vault.ts";
import { callInProcess } from "./helpers/in-process.ts";
import { sampleBrief } from "./helpers/phase3.ts";
import { seededBrief } from "./helpers/phase4.ts";
import { mailsTo, seedInvitation } from "./helpers/phase6.ts";
import { freshEmail, page, post } from "./helpers/signin.ts";

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
// A UTC day far ahead: the windows of these tests never meet a real one, and the rows other tests
// of this file seed are older than every hour counted here.
const BASE = windowStart(Date.now(), "day") + 20 * DAY;
const SITE = env.PUBLIC_BASE_URL.replace(/\/+$/, "");

afterEach(() => {
  vi.useRealTimers();
});

async function newSender(
  prefix: string,
  createdAt: number,
): Promise<{ id: string; email: string }> {
  const id = `u-${prefix}-${crypto.randomUUID().slice(0, 12)}`;
  const email = freshEmail(prefix);
  await env.DB.prepare(
    `INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt")
     VALUES (?1, ?2, ?3, 1, ?4, ?4)`,
  )
    .bind(id, "Expéditrice Plafonnée", email, new Date(createdAt).toISOString())
    .run();
  return { id, email };
}

// An account old enough for the full daily cap, as of the fake clock BASE.
function agedSender(prefix: string) {
  return newSender(prefix, BASE - 30 * DAY);
}

async function invite(senderId: string, address: string, now: number) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  return callInProcess(env, senderId, "send_message", {
    to: address,
    ...sampleBrief("CANARY-CAPS"),
  });
}

async function count(sql: string, ...binds: unknown[]): Promise<number> {
  const row = await env.DB.prepare(sql)
    .bind(...binds)
    .first<{ n: number | null }>();
  return Number(row?.n ?? 0);
}

const units = (senderId: string) =>
  count(
    "SELECT sum(count) AS n FROM rate_bucket WHERE key LIKE ?1",
    `u:${senderId}:send:%`,
  );
const invitations = (senderId: string) =>
  count(
    "SELECT count(*) AS n FROM brief_invitation WHERE sender_id = ?1",
    senderId,
  );
const ledger = (senderId: string) =>
  count("SELECT count(*) AS n FROM credit_ledger WHERE user_id = ?1", senderId);

// A direct call of the use case: no tool, no phase-4 units, so that the cap inside the INSERT is
// the only thing that can refuse.
async function createDirect(senderId: string, address: string, now: number) {
  const brief = seededBrief("Titre du brief", "Contexte du brief.");
  const canonical = canonicalBriefMarkdown(brief);
  return createInvitation(
    {
      db: env.DB,
      ring: await keyringFromEnv(env),
      keys: await inviteKeys(env.INVITATION_SECRET),
      now,
    },
    {
      senderId,
      address,
      brief,
      canonical,
      digest: await briefDigest(canonical),
      canonV: CANON_VERSION,
    },
  );
}

describe("the invitation caps", { timeout: 120_000 }, () => {
  it("takes one send unit and one ledger line per created invitation, and nothing for a replay", async () => {
    const sender = await agedSender("caps-unit");
    const address = freshEmail("unit");
    const first = await invite(sender.id, address, BASE);
    expect(first.isError).toBe(false);
    expect(await units(sender.id)).toBe(2);
    expect(await ledger(sender.id)).toBe(1);
    const again = await invite(sender.id, address, BASE + 1000);
    expect(again.blocks[0] === first.blocks[0]).toBe(true);
    expect(await units(sender.id)).toBe(2);
    expect(await ledger(sender.id)).toBe(1);
    expect(await invitations(sender.id)).toBe(1);
  });

  it("allows ten invitations in a rolling 24 hours, refuses the eleventh with the next possible time, and allows one again then", async () => {
    const sender = await agedSender("caps-day");
    const times: number[] = [];
    for (let index = 0; index < INVITE_LIMITS.perSenderPer24h; index += 1) {
      const at = BASE + index * 2 * HOUR;
      times.push(at);
      const call = await invite(sender.id, freshEmail("day"), at);
      expect(call.isError, call.blocks[0]).toBe(false);
    }
    const unitsBefore = await units(sender.id);
    const ledgerBefore = await ledger(sender.id);
    const refused = await invite(
      sender.id,
      freshEmail("day-11"),
      BASE + 19 * HOUR,
    );
    expect(refused.isError).toBe(true);
    expect(refused.blocks[0]).toBe(
      invitationCapText("limite_invitations_jour", {
        n: INVITE_LIMITS.perSenderPer24h,
        nextAt: BASE + DAY,
      }),
    );
    expect(refused.blocks[0]).toContain(
      "Invitation refusée (limite_invitations_jour) : 10 invitations par période de 24 heures pour ce compte. Aucun message n'est parti. Nouvelle invitation possible à partir de ",
    );
    expect(refused.blocks[0]).toContain(isoUtc(BASE + DAY));
    expect(refused.blocks[0]).not.toMatch(
      /\/i\/|\b[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}\b/,
    );
    // The refusal gave its unit back and wrote no ledger line.
    expect(await units(sender.id)).toBe(unitsBefore);
    expect(await ledger(sender.id)).toBe(ledgerBefore);
    expect(await invitations(sender.id)).toBe(10);
    const later = await invite(sender.id, freshEmail("day-12"), BASE + DAY + 1);
    expect(later.isError, later.blocks[0]).toBe(false);
    expect(await invitations(sender.id)).toBe(11);
  });

  it("keeps the phase-4 hour text when ten invitations are asked within one hour", async () => {
    const sender = await agedSender("caps-hour");
    for (let index = 0; index < LIMITS.sendsPerHour; index += 1) {
      const call = await invite(
        sender.id,
        freshEmail("hour"),
        BASE + 3 * DAY + index * 1000,
      );
      expect(call.isError).toBe(false);
    }
    const refused = await invite(
      sender.id,
      freshEmail("hour-11"),
      BASE + 3 * DAY + 20_000,
    );
    expect(refused.isError).toBe(true);
    expect(refused.blocks[0]).toBe(
      capText("limite_envois_heure", { retryAt: BASE + 3 * DAY + HOUR }),
    );
    expect(await invitations(sender.id)).toBe(10);
  });

  it("refuses the fourth invitation of an account younger than 24 hours", async () => {
    const created = BASE + 6 * DAY;
    const sender = await newSender("caps-young", created);
    const times: number[] = [];
    for (
      let index = 0;
      index < INVITE_LIMITS.perYoungSenderPer24h;
      index += 1
    ) {
      const at = created + HOUR + index * 5 * 60 * 1000;
      times.push(at);
      const call = await invite(sender.id, freshEmail("young"), at);
      expect(call.isError, call.blocks[0]).toBe(false);
    }
    const refused = await invite(
      sender.id,
      freshEmail("young-4"),
      created + 2 * HOUR,
    );
    expect(refused.isError).toBe(true);
    expect(refused.blocks[0]).toBe(
      invitationCapText("limite_invitations_nouveau_compte", {
        n: INVITE_LIMITS.perYoungSenderPer24h,
        nextAt: (times[0] ?? 0) + DAY,
      }),
    );
    expect(refused.blocks[0]).toContain("limite_invitations_nouveau_compte");
    expect(refused.blocks[0]).toContain(
      " 3 invitations pendant les 24 premières heures d'un compte.",
    );
    expect(await invitations(sender.id)).toBe(3);
  });

  it("refuses the 26th open invitation, and never counts an invitation that ran out of time", async () => {
    const sender = await agedSender("caps-open");
    const now = BASE + 9 * DAY;
    // 24 open invitations created over several days (a few a day), three more that ran out.
    for (let index = 0; index < 24; index += 1) {
      await seedInvitation({
        senderId: sender.id,
        state: index % 4 === 0 ? "claimed" : "pending",
        createdAt: now - (1 + (index % 6)) * 2 * DAY - index * 1000,
        expiresAt: now + 3 * DAY,
      });
    }
    for (let index = 0; index < 3; index += 1) {
      await seedInvitation({
        senderId: sender.id,
        state: "pending",
        createdAt: now - 8 * DAY - index * 1000,
        expiresAt: now - HOUR,
      });
    }
    const twentyFifth = await invite(sender.id, freshEmail("open-25"), now);
    expect(twentyFifth.isError, twentyFifth.blocks[0]).toBe(false);
    const refused = await invite(
      sender.id,
      freshEmail("open-26"),
      now + 60_000,
    );
    expect(refused.isError).toBe(true);
    expect(refused.blocks[0]).toBe(
      invitationCapText("limite_invitations_en_attente", {
        n: INVITE_LIMITS.maxOpenPerSender,
      }),
    );
    expect(refused.blocks[0]).toContain(
      "Invitation refusée (limite_invitations_en_attente) : 25 invitations de ce compte attendent déjà une réponse.",
    );
  });

  it("never creates more than the cap when fifteen calls run together", async () => {
    const sender = await agedSender("caps-race");
    const now = BASE + 12 * DAY;
    const results = await Promise.all(
      Array.from({ length: 15 }, () =>
        createDirect(sender.id, freshEmail("race"), now),
      ),
    );
    const outcomes = results.map((result) => String(result.outcome));
    expect(outcomes.filter((outcome) => outcome === "created")).toHaveLength(
      10,
    );
    expect(outcomes.filter((outcome) => outcome === "cap_day")).toHaveLength(5);
    expect(await invitations(sender.id)).toBe(10);
    expect(await ledger(sender.id)).toBe(10);
  });

  it("takes the send units of ten calls only when fifteen tool calls run together", async () => {
    const sender = await agedSender("caps-race-tool");
    const now = BASE + 13 * DAY;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    const calls = await Promise.all(
      Array.from({ length: 15 }, () =>
        callInProcess(env, sender.id, "send_message", {
          to: freshEmail("race-tool"),
          ...sampleBrief("CANARY-RACE"),
        }),
      ),
    );
    expect(calls.filter((call) => !call.isError)).toHaveLength(10);
    expect(await invitations(sender.id)).toBe(10);
    expect(await ledger(sender.id)).toBe(10);
    // Hour and day slots of the ten created invitations only; the refused five gave theirs back.
    expect(await units(sender.id)).toBe(20);
  });

  it("answers a suppressed address with the created shape, an inert row and a link that leads nowhere", async () => {
    const sender = await agedSender("caps-suppressed");
    const address = freshEmail("suppressed");
    const keys = await inviteKeys(env.INVITATION_SECRET);
    await env.DB.prepare(
      "INSERT INTO invitation_suppression (invitee_hmac, created_at) VALUES (?1, ?2)",
    )
      .bind(await addressHmac(keys.piiKey, address), BASE)
      .run();
    const open = await invite(sender.id, freshEmail("normal"), BASE + 15 * DAY);
    const call = await invite(sender.id, address, BASE + 15 * DAY + 1000);
    expect(call.isError).toBe(false);
    expect(call.blocks[0]?.startsWith("Invitation créée.")).toBe(true);
    // Same seven lines as a normal invitation (markers replacing what differs).
    const mark = (text: string) =>
      text
        .replace(/\/i\/[0-9a-f]{40}/g, "/i/T")
        .replace(
          /\b[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}\b/g,
          "C",
        )
        .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z/g, "D")
        .replace(/\b[a-z]\*\*\*@[^\s)»]+/g, "H");
    expect(mark(call.blocks[0] ?? "") === mark(open.blocks[0] ?? "")).toBe(
      true,
    );
    const row = await env.DB.prepare(
      `SELECT inert, ciphertext, wrap, wrap_ref, state, id FROM brief_invitation
        WHERE sender_id = ?1 AND invitee_hmac = ?2`,
    )
      .bind(sender.id, await addressHmac(keys.piiKey, address))
      .first<{
        inert: number;
        ciphertext: unknown;
        wrap: unknown;
        wrap_ref: unknown;
        state: string;
        id: string;
      }>();
    expect(row?.inert).toBe(1);
    expect(row?.ciphertext).toBeNull();
    expect(row?.wrap).toBeNull();
    expect(row?.wrap_ref).toBeNull();
    expect(row?.state).toBe("pending");
    // Counted like any invitation: one ledger line each.
    expect(await ledger(sender.id)).toBe(2);
    expect(await invitations(sender.id)).toBe(2);

    vi.useRealTimers();
    const token = /\/i\/([0-9a-f]{40})/.exec(call.blocks[0] ?? "")?.[1] ?? "";
    const code =
      /\b([0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4})\b/.exec(
        call.blocks[0] ?? "",
      )?.[1];
    // The link leads to the neutral page, the same as an unknown token.
    const inert = await page(`/i/${token}`);
    const unknown = await page(`/i/${"0".repeat(40)}`);
    expect(inert.response.status).toBe(404);
    expect(inert.html === unknown.html).toBe(true);
    // No mail to the address, whatever the visitor does.
    const mailsBefore = mailsTo(address);
    await post(`/i/${token}/code`, { email: address });
    expect(mailsTo(address)).toBe(mailsBefore);
    // The backup code opens nothing: the uniform error of an unknown code.
    const byCode = await post("/invitation", { code: code ?? "" });
    const byUnknown = await post("/invitation", { code: "0000-0000-0000" });
    expect(byCode.status).toBe(byUnknown.status);
    expect((await byCode.text()) === (await byUnknown.text())).toBe(true);
  });

  it("makes the third sender's invitation inert once two others invited the address within 24 hours, and ignores an older one", async () => {
    const address = freshEmail("popular");
    const now = BASE + 17 * DAY;
    const first = await agedSender("caps-pop-1");
    const second = await agedSender("caps-pop-2");
    const third = await agedSender("caps-pop-3");
    const fourth = await agedSender("caps-pop-4");
    const stale = await agedSender("caps-pop-5");
    const keys = await inviteKeys(env.INVITATION_SECRET);
    const hmac = await addressHmac(keys.piiKey, address);
    // An invitation from 25 hours earlier by another sender does not count.
    await seedInvitation({
      senderId: stale.id,
      address,
      createdAt: now - 25 * HOUR,
      expiresAt: now + 5 * DAY,
    });
    const a = await invite(first.id, address, now);
    const b = await invite(second.id, address, now + 1000);
    const c = await invite(third.id, address, now + 2000);
    const d = await invite(fourth.id, address, now + 3000);
    for (const call of [a, b, c, d]) {
      expect(call.isError, call.blocks[0]).toBe(false);
      expect(call.blocks[0]?.startsWith("Invitation créée.")).toBe(true);
    }
    const inert = async (senderId: string) =>
      (
        await env.DB.prepare(
          "SELECT inert FROM brief_invitation WHERE sender_id = ?1 AND invitee_hmac = ?2",
        )
          .bind(senderId, hmac)
          .first<{ inert: number }>()
      )?.inert;
    expect(await inert(first.id)).toBe(0);
    expect(await inert(second.id)).toBe(0);
    expect(await inert(third.id)).toBe(1);
    expect(await inert(fourth.id)).toBe(1);
    expect(await ledger(third.id)).toBe(1);
    const ciphertext = await env.DB.prepare(
      "SELECT ciphertext FROM brief_invitation WHERE sender_id = ?1 AND invitee_hmac = ?2",
    )
      .bind(third.id, hmac)
      .first<{ ciphertext: unknown }>();
    expect(ciphertext?.ciphertext).toBeNull();
  });

  it("aligns a pending row of the pair that ran out of time to expired and creates a new invitation", async () => {
    const sender = await agedSender("caps-expired");
    const address = freshEmail("expired");
    const now = BASE + 19 * DAY;
    const old = await seedInvitation({
      senderId: sender.id,
      address,
      state: "pending",
      createdAt: now - 15 * DAY,
      expiresAt: now - 1,
    });
    const call = await invite(sender.id, address, now);
    expect(call.isError, call.blocks[0]).toBe(false);
    expect(call.blocks[0]?.startsWith("Invitation créée.")).toBe(true);
    const aligned = await env.DB.prepare(
      "SELECT state, resolved_at FROM brief_invitation WHERE id = ?1",
    )
      .bind(old.id)
      .first<{ state: string; resolved_at: number }>();
    expect(aligned?.state).toBe("expired");
    expect(aligned?.resolved_at).toBe(now);
    expect(await invitations(sender.id)).toBe(2);
  });

  // Last in the file on purpose: the seeded rows of the breaker sit in the last hour of the clock.
  it("answers the service limit identically for the global breaker and for a suspended account", async () => {
    const now = BASE + 30 * DAY;
    const other = await agedSender("caps-breaker-other");
    for (let index = 0; index < INVITE_LIMITS.globalPerHour; index += 1) {
      await seedInvitation({
        senderId: other.id,
        createdAt: now - 10 * 60 * 1000 - index,
        expiresAt: now + 5 * DAY,
      });
    }
    const victim = await agedSender("caps-breaker-victim");
    const unitsBefore = await units(victim.id);
    const breaker = await invite(victim.id, freshEmail("breaker"), now);
    expect(breaker.isError).toBe(true);
    expect(breaker.blocks[0]).toBe(invitationServiceLimitText());
    expect(breaker.blocks[0]).toContain("limite_invitations_service");
    expect(await invitations(victim.id)).toBe(0);
    expect(await ledger(victim.id)).toBe(0);
    expect(await units(victim.id)).toBe(unitsBefore);

    // Two hours later the hour is clear; a sender with three reports in 30 days is suspended.
    const later = now + 2 * HOUR;
    const reported = await agedSender("caps-reported");
    for (
      let index = 0;
      index < INVITE_LIMITS.reportsToSuspend - 1;
      index += 1
    ) {
      await env.DB.prepare(
        "INSERT INTO invitation_report (invitation_id, sender_id, reason, created_at) VALUES (?1, ?2, 'spam', ?3)",
      )
        .bind(crypto.randomUUID().replaceAll("-", ""), reported.id, later - DAY)
        .run();
    }
    const twoReports = await invite(
      reported.id,
      freshEmail("two-reports"),
      later,
    );
    expect(twoReports.isError, twoReports.blocks[0]).toBe(false);
    await env.DB.prepare(
      "INSERT INTO invitation_report (invitation_id, sender_id, reason, created_at) VALUES (?1, ?2, 'spam', ?3)",
    )
      .bind(
        crypto.randomUUID().replaceAll("-", ""),
        reported.id,
        later - 2 * DAY,
      )
      .run();
    const suspended = await invite(
      reported.id,
      freshEmail("suspended"),
      later + 1000,
    );
    expect(suspended.isError).toBe(true);
    expect(suspended.blocks[0] === breaker.blocks[0]).toBe(true);
    // A report older than the window counts for nothing.
    const old = await agedSender("caps-old-reports");
    for (let index = 0; index < 5; index += 1) {
      await env.DB.prepare(
        "INSERT INTO invitation_report (invitation_id, sender_id, reason, created_at) VALUES (?1, ?2, 'autre', ?3)",
      )
        .bind(
          crypto.randomUUID().replaceAll("-", ""),
          old.id,
          later - INVITE_LIMITS.reportWindowMs - DAY,
        )
        .run();
    }
    const fine = await invite(old.id, freshEmail("old-reports"), later + 2000);
    expect(fine.isError, fine.blocks[0]).toBe(false);
    expect(SITE.length).toBeGreaterThan(0);
  });
});
