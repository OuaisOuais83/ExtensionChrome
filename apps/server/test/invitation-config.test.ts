// Plan 06-01: the invitation switch and the schema it guards. invitationsOpen is fail-closed (only
// the exact flag "true" with both legal values resolved opens anything), the numbers of the caps and
// of the retention come from one object, and the three phase-6 tables cannot hold a clear invited
// address, a raw link token or a raw code (their CHECK lists are read from sqlite_master).
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  INVITE_LIMITS,
  invitationConfigProblems,
  invitationsOpen,
  legalValues,
} from "../src/core/invite/config.ts";

const HEX32 = "0123456789abcdef0123456789abcdef";
const HEX64 = HEX32 + HEX32;

function tableSql(name: string): Promise<string> {
  return env.DB.prepare(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?1",
  )
    .bind(name)
    .first<{ sql: string }>()
    .then((row) => row?.sql ?? "");
}

// A complete brief_invitation row; each test overrides what it wants to break.
async function insertInvitation(
  overrides: Record<string, unknown> = {},
): Promise<void> {
  const unique = crypto.randomUUID().replaceAll("-", "");
  const row: Record<string, unknown> = {
    id: unique,
    sender_id: "u-config-sender",
    message_id: `msg_${"A".repeat(22)}`,
    invitee_hmac: HEX64,
    invitee_hint: "p***@example.test",
    token_hash: (unique + HEX32).slice(0, 64),
    code_hash: (HEX32 + unique).slice(0, 64),
    state: "pending",
    content_sha256: HEX64,
    size_chars: 10,
    size_bytes: 10,
    canon_v: 1,
    created_at: 1,
    expires_at: 2,
    ...overrides,
  };
  const columns = Object.keys(row);
  await env.DB.prepare(
    `INSERT INTO brief_invitation (${columns.join(", ")})
     VALUES (${columns.map((_, index) => `?${index + 1}`).join(", ")})`,
  )
    .bind(...Object.values(row))
    .run();
}

async function seedSender(id: string): Promise<void> {
  await env.DB.prepare(
    `INSERT OR IGNORE INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt")
     VALUES (?1, 'Config Sender', ?2, 1, 1, 1)`,
  )
    .bind(id, `${id}@relay.invalid`)
    .run();
}

describe("invitationsOpen and invitationConfigProblems", () => {
  it("is open with the bound test configuration", () => {
    expect(invitationsOpen(env)).toBe(true);
    expect(invitationConfigProblems(env)).toEqual([]);
    const { responsable, contactRgpd } = legalValues(env);
    expect(responsable).not.toBe("");
    expect(contactRgpd).not.toBe("");
  });

  it("is closed, with flag_off, when the flag is anything but the exact string true", () => {
    expect(invitationsOpen({ ...env, INVITATIONS_ENABLED: "false" })).toBe(
      false,
    );
    expect(
      invitationConfigProblems({ ...env, INVITATIONS_ENABLED: "false" }),
    ).toEqual(["flag_off"]);
    for (const flag of ["TRUE", "1", "True", "yes", " true", "", "on"]) {
      const closed = { ...env, INVITATIONS_ENABLED: flag };
      expect(invitationsOpen(closed), flag).toBe(false);
      expect(invitationConfigProblems(closed), flag).toContain("flag_off");
    }
  });

  it("is closed, with legal_unresolved, when a legal value is empty or still a placeholder", () => {
    const emptyResponsable = { ...env, LEGAL_RESPONSABLE: "" };
    expect(invitationsOpen(emptyResponsable)).toBe(false);
    expect(invitationConfigProblems(emptyResponsable)).toEqual([
      "legal_unresolved",
    ]);
    expect(invitationsOpen({ ...env, LEGAL_RESPONSABLE: "   " })).toBe(false);
    const placeholder = { ...env, LEGAL_CONTACT_RGPD: "{CONTACT_RGPD}" };
    expect(invitationsOpen(placeholder)).toBe(false);
    expect(invitationConfigProblems(placeholder)).toEqual(["legal_unresolved"]);
    expect(
      invitationConfigProblems({
        ...env,
        INVITATIONS_ENABLED: "false",
        LEGAL_RESPONSABLE: "",
      }),
    ).toEqual(["flag_off", "legal_unresolved"]);
  });

  it("is closed when the bindings are absent (a Worker deployed without them)", () => {
    expect(invitationsOpen({})).toBe(false);
    expect(invitationConfigProblems({})).toEqual([
      "flag_off",
      "legal_unresolved",
    ]);
  });

  it("trims the legal values it returns", () => {
    expect(
      legalValues({
        LEGAL_RESPONSABLE: "  Moi  ",
        LEGAL_CONTACT_RGPD: " a@b.fr ",
      }),
    ).toEqual({ responsable: "Moi", contactRgpd: "a@b.fr" });
  });
});

describe("INVITE_LIMITS", () => {
  it("holds the numbers of decisions P7 and P8", () => {
    const hour = 3600 * 1000;
    const day = 24 * hour;
    expect(INVITE_LIMITS).toEqual({
      linkTtlMs: 14 * day,
      purgeGraceMs: 7 * day,
      rollingWindowMs: day,
      perSenderPer24h: 10,
      perYoungSenderPer24h: 3,
      youngAccountMs: day,
      maxOpenPerSender: 25,
      perInviteeOtherSendersPer24h: 2,
      globalPerHour: 200,
      reportsToSuspend: 3,
      reportWindowMs: 30 * day,
      reportRetentionMs: 90 * day,
      maxOtpSends: 5,
      ipPerMinute: 10,
    });
  });
});

describe("the phase-6 tables of migration 0013_invitations", () => {
  it("creates brief_invitation with the eight stored states and no clear-text column", async () => {
    const sql = await tableSql("brief_invitation");
    expect(sql).toContain(
      "state IN ('pending', 'claimed', 'confirmed', 'declined', 'reported', 'sender_declined',\n              'revoked', 'expired')",
    );
    const columns = await env.DB.prepare(
      "SELECT name FROM pragma_table_info('brief_invitation')",
    ).all<{ name: string }>();
    for (const { name } of columns.results) {
      expect(name, name).not.toMatch(
        /^(email|address|token|code|name|text|title)$/,
      );
    }
    expect(columns.results.map((column) => column.name)).toEqual(
      expect.arrayContaining([
        "invitee_hmac",
        "invitee_hint",
        "token_hash",
        "code_hash",
        "inert",
        "ciphertext",
        "wrap_ref",
        "wrap",
      ]),
    );
  });

  it("creates invitation_suppression and invitation_report with their CHECK lists", async () => {
    expect(await tableSql("invitation_suppression")).toContain(
      "length(invitee_hmac) = 64",
    );
    const report = await tableSql("invitation_report");
    expect(report).toContain(
      "reason IN ('inconnu', 'spam', 'phishing', 'autre')",
    );
    expect(report).not.toContain("REFERENCES brief_invitation");
  });

  it("creates the five indexes of brief_invitation and the report index", async () => {
    const expected: Array<[string, string]> = [
      [
        "brief_invitation_sender_created",
        "brief_invitation(sender_id, created_at)",
      ],
      [
        "brief_invitation_invitee_created",
        "brief_invitation(invitee_hmac, created_at) WHERE invitee_hmac IS NOT NULL",
      ],
      [
        "brief_invitation_open_pair",
        "CREATE UNIQUE INDEX brief_invitation_open_pair",
      ],
      ["brief_invitation_state_expires", "brief_invitation(state, expires_at)"],
      ["brief_invitation_created", "brief_invitation(created_at)"],
      ["invitation_report_sender", "invitation_report(sender_id, created_at)"],
    ];
    for (const [name, definition] of expected) {
      const row = await env.DB.prepare(
        "SELECT sql FROM sqlite_master WHERE type = 'index' AND name = ?1",
      )
        .bind(name)
        .first<{ sql: string }>();
      expect(row?.sql, name).toContain(definition);
    }
    const pair = await env.DB.prepare(
      "SELECT sql FROM sqlite_master WHERE name = 'brief_invitation_open_pair'",
    ).first<{ sql: string }>();
    expect(pair?.sql).toContain("WHERE state IN ('pending', 'claimed')");
  });

  it("accepts a well-formed row and refuses an unknown state, a short token hash and an uppercase id", async () => {
    await seedSender("u-config-sender");
    await expect(insertInvitation()).resolves.toBeUndefined();
    await expect(insertInvitation({ state: "unknown" })).rejects.toThrow();
    await expect(
      insertInvitation({ token_hash: HEX32.slice(0, 7) + HEX32 }),
    ).rejects.toThrow();
    await expect(
      insertInvitation({ id: "0123456789ABCDEF0123456789abcdef" }),
    ).rejects.toThrow();
    await expect(
      insertInvitation({ invitee_hmac: "a@b.test" }),
    ).rejects.toThrow();
    await expect(
      insertInvitation({ invitee_hint: "x".repeat(261) }),
    ).rejects.toThrow();
    await expect(
      insertInvitation({ message_id: "msg_short" }),
    ).rejects.toThrow();
    await expect(insertInvitation({ inert: 2 })).rejects.toThrow();
    await expect(insertInvitation({ size_chars: 0 })).rejects.toThrow();
  });

  it("allows one open invitation per sender and invited address, not a second", async () => {
    await seedSender("u-config-pair");
    const hmac = `${"b".repeat(32)}${"c".repeat(32)}`;
    await insertInvitation({
      sender_id: "u-config-pair",
      invitee_hmac: hmac,
      message_id: `msg_${"B".repeat(22)}`,
    });
    await expect(
      insertInvitation({
        sender_id: "u-config-pair",
        invitee_hmac: hmac,
        message_id: `msg_${"C".repeat(22)}`,
      }),
    ).rejects.toThrow();
    // A closed invitation does not block a new one for the same pair.
    await insertInvitation({
      sender_id: "u-config-pair",
      invitee_hmac: hmac,
      state: "expired",
      message_id: `msg_${"D".repeat(22)}`,
    });
  });

  it("refuses a sender who claims their own invitation and a report reason outside the list", async () => {
    await seedSender("u-config-self");
    await expect(
      insertInvitation({
        sender_id: "u-config-self",
        claimed_by: "u-config-self",
        message_id: `msg_${"E".repeat(22)}`,
      }),
    ).rejects.toThrow();
    await expect(
      env.DB.prepare(
        "INSERT INTO invitation_report (invitation_id, sender_id, reason, created_at) VALUES (?1, ?2, 'insulte', 1)",
      )
        .bind(HEX32, "u-config-self")
        .run(),
    ).rejects.toThrow();
    await env.DB.prepare(
      "INSERT INTO invitation_report (invitation_id, sender_id, reason, created_at) VALUES (?1, ?2, 'spam', 1)",
    )
      .bind(HEX32, "u-config-self")
      .run();
    await expect(
      env.DB.prepare(
        "INSERT INTO invitation_report (invitation_id, sender_id, reason, created_at) VALUES (?1, ?2, 'spam', 2)",
      )
        .bind(HEX32, "u-config-self")
        .run(),
    ).rejects.toThrow();
  });
});
