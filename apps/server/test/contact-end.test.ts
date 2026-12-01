// Ending a contact (plan 05-05, CONT-02, UI-SPEC D44, D45, D51, D52, D53): endContact closes both
// directed rows in one D1 batch and erases the other person's undecided messages to the viewer;
// delete and block run the same statements on the other person's data, so that nothing the other
// person owns tells which one it was. Read taint and held sends are never written. Contacts are
// built through the real invitation and confirmation flow, messages through the real tool.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import {
  endContact,
  getContactForOwner,
  listContactsPage,
  unblockContact,
} from "../src/core/contacts.ts";
import { testOutbox } from "../src/email/sender.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import { invitationOf } from "./helpers/phase3-journey.ts";
import { openMessage, tableSnapshot } from "./helpers/phase4.ts";
import {
  contactIdOf,
  forceNotificationPending,
  keyCount,
  messageRow,
  normaliseForCompare,
  notificationState,
  sendBrief,
} from "./helpers/phase5.ts";
import { addressShape } from "./helpers/phase6.ts";
import { freshEmail, post } from "./helpers/signin.ts";

const NOT_FOUND = "Aucun message accessible avec cet identifiant.";

interface Scenario {
  v: ClaudeAccount;
  o: ClaudeAccount;
  vCt: string;
  oCt: string;
  // O → V, delivered, undecided: erased by the end of the contact.
  m1: string;
  // O → V, accepted by V: untouched.
  m2: string;
  // V → O, accepted by O and opened by O's Claude (O is tainted): untouched.
  m0: string;
  // V → O, delivered: untouched.
  m3: string;
  // A request V received (O claimed V's second link) and a request O received (V claimed O's).
  reqVO: string;
  reqOV: string;
}

function randomId22(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function scenario(prefix: string): Promise<Scenario> {
  const v = await accountWithClaude(`${prefix}-v`, "Viva Spectatrice");
  const o = await accountWithClaude(`${prefix}-o`, "Oscar Autre");
  // Both of V's links and O's link are claimed before the first one is confirmed: once a contact
  // exists, a claim between the two changes nothing.
  const l1 = await invitationOf(v);
  const l2 = await invitationOf(v);
  const l3 = await invitationOf(o);
  for (const link of [l1, l2]) {
    const claimed = await post(
      `${link.invitationPath}/accepter`,
      {},
      { cookie: o.cookie },
    );
    expect(claimed.status).toBe(303);
  }
  const claimedByV = await post(
    `${l3.invitationPath}/accepter`,
    {},
    { cookie: v.cookie },
  );
  expect(claimedByV.status).toBe(303);
  const requests = await env.DB.prepare(
    `SELECT id FROM contact_invitation WHERE inviter_id = ?1 AND state = 'claimed'
      ORDER BY claimed_at, id`,
  )
    .bind(v.id)
    .all<{ id: string }>();
  const first = requests.results[0]?.id as string;
  const reqVO = requests.results[1]?.id as string;
  const confirmed = await post(
    `/contacts/demandes/${first}/confirmer`,
    {},
    { cookie: v.cookie },
  );
  expect(confirmed.status).toBe(303);
  const reqOV = (
    await env.DB.prepare(
      "SELECT id FROM contact_invitation WHERE inviter_id = ?1 AND state = 'claimed'",
    )
      .bind(o.id)
      .first<{ id: string }>()
  )?.id as string;
  expect(reqVO).toBeTruthy();
  expect(reqOV).toBeTruthy();

  const m1 = (await sendBrief(o, v.email, `${prefix}-M1`)).id;
  const m2 = (await sendBrief(o, v.email, `${prefix}-M2`)).id;
  expect(
    (await post(`/messages/${m2}/accepter`, {}, { cookie: v.cookie })).status,
  ).toBe(303);
  const m0 = (await sendBrief(v, o.email, `${prefix}-M0`)).id;
  expect(
    (await post(`/messages/${m0}/accepter`, {}, { cookie: o.cookie })).status,
  ).toBe(303);
  // O's Claude reads V's message: O is tainted, and the next send of O is held.
  expect((await openMessage(o.token, m0)).isError).toBe(false);
  const held = await callTool(o.token, "send_message", {
    to: v.email,
    ...sampleBrief(`${prefix}-HELD`),
  });
  expect(held.isError).toBe(false);
  const m3 = (await sendBrief(v, o.email, `${prefix}-M3`)).id;
  return {
    v,
    o,
    vCt: await contactIdOf(v.id, o.id),
    oCt: await contactIdOf(o.id, v.id),
    m1,
    m2,
    m0,
    m3,
    reqVO,
    reqOV,
  };
}

// The state the mailer sees between the send batch and the moment it claims the row.
async function arm(s: Scenario): Promise<void> {
  await forceNotificationPending("message_received", s.m1);
  await forceNotificationPending("contact_request", s.reqVO);
  await forceNotificationPending("contact_request", s.reqOV);
}

interface ContactDbRow {
  status: string;
  status_at: number | null;
  created_at: number;
}

async function contactRow(
  ownerId: string,
  otherId: string,
): Promise<ContactDbRow> {
  return (await env.DB.prepare(
    `SELECT status, status_at, created_at FROM contact
      WHERE owner_id = ?1 AND contact_user_id = ?2`,
  )
    .bind(ownerId, otherId)
    .first<ContactDbRow>()) as ContactDbRow;
}

function rel(value: number | null, now: number): string | null {
  if (value === null) {
    return null;
  }
  return value === now ? "NOW" : "OTHER";
}

// Everything the other person owns that the end of the contact can touch, by role and not by id,
// with timestamps compared to the action time.
async function otherView(s: Scenario, now: number): Promise<string> {
  const contacts = await env.DB.prepare(
    "SELECT status, status_at FROM contact WHERE owner_id = ?1",
  )
    .bind(s.o.id)
    .all<{ status: string; status_at: number | null }>();
  const messages: Record<string, unknown> = {};
  for (const [label, id] of [
    ["m0", s.m0],
    ["m1", s.m1],
    ["m2", s.m2],
    ["m3", s.m3],
  ] as const) {
    const row = await messageRow(id);
    messages[label] = {
      state: row?.state,
      expiresAt: rel(row?.expires_at ?? null, now),
      purgedAt: rel(row?.purged_at ?? null, now),
      acceptedAt: row?.accepted_at === null ? null : "SET",
      readAt: row?.read_at === null ? null : "SET",
      recalledAt: row?.recalled_at === null ? null : "SET",
      bytes: row?.ciphertext !== null,
      keys: await keyCount(id),
    };
  }
  const invitations: Record<string, unknown> = {};
  for (const [label, id] of [
    ["reqVO", s.reqVO],
    ["reqOV", s.reqOV],
  ] as const) {
    const row = await env.DB.prepare(
      "SELECT state, resolved_at FROM contact_invitation WHERE id = ?1",
    )
      .bind(id)
      .first<{ state: string; resolved_at: number | null }>();
    invitations[label] = {
      state: row?.state,
      resolvedAt: rel(row?.resolved_at ?? null, now),
    };
  }
  const notifications = {
    m1: await notificationState("message_received", s.m1),
    reqVO: await notificationState("contact_request", s.reqVO),
    reqOV: await notificationState("contact_request", s.reqOV),
  };
  return normaliseForCompare(
    JSON.stringify({
      contacts: contacts.results.map((row) => ({
        status: row.status,
        statusAt: rel(row.status_at, now),
      })),
      messages,
      invitations,
      notifications,
    }),
    {
      [s.o.email]: "{o}",
      [s.v.email]: "{v}",
      [s.o.id]: "{oid}",
      [s.v.id]: "{vid}",
    },
  );
}

const TAINT_TABLES = ["read_taint", "pending_send"];

describe("endContact", () => {
  let del: Scenario;
  let blk: Scenario;
  const NOW = Date.now() + 1000;
  let before: { del: string; blk: string };
  let outbox: number;
  let results: { del: boolean; blk: boolean };

  beforeAll(async () => {
    del = await scenario("p5-end-del");
    blk = await scenario("p5-end-blk");
    for (const s of [del, blk]) {
      // The confirmation creates the rows through the real flow: status_at is set on insert.
      const row = await contactRow(s.v.id, s.o.id);
      expect(row.status_at).toBe(row.created_at);
      await arm(s);
    }
    before = {
      del: await tableSnapshot(TAINT_TABLES),
      blk: "",
    };
    outbox = testOutbox().length;
    results = {
      del: (await endContact(env.DB, del.v.id, del.vCt, "removed", NOW))
        .changed,
      blk: (await endContact(env.DB, blk.v.id, blk.vCt, "blocked", NOW))
        .changed,
    };
  });

  it("closes both directed rows: the viewer's row takes the mode, the other person's row is removed, both dated now", async () => {
    expect(results).toEqual({ del: true, blk: true });
    const vDel = await contactRow(del.v.id, del.o.id);
    const oDel = await contactRow(del.o.id, del.v.id);
    expect(vDel).toMatchObject({ status: "removed", status_at: NOW });
    expect(oDel).toMatchObject({ status: "removed", status_at: NOW });
    const vBlk = await contactRow(blk.v.id, blk.o.id);
    const oBlk = await contactRow(blk.o.id, blk.v.id);
    expect(vBlk).toMatchObject({ status: "blocked", status_at: NOW });
    expect(oBlk).toMatchObject({ status: "removed", status_at: NOW });
  });

  it("erases the other person's undecided message to the viewer and nothing else of the messages", async () => {
    for (const s of [del, blk]) {
      const m1 = await messageRow(s.m1);
      expect(m1).toMatchObject({
        state: "expired",
        expires_at: NOW,
        purged_at: NOW,
        ciphertext: null,
      });
      expect(await keyCount(s.m1)).toBe(0);
      expect(await notificationState("message_received", s.m1)).toBe(
        "suppressed",
      );
      // Accepted by the viewer: untouched. Sent by the viewer: untouched.
      const m2 = await messageRow(s.m2);
      expect(m2?.state).toBe("accepted");
      expect(m2?.ciphertext).not.toBeNull();
      expect(m2?.purged_at).toBeNull();
      expect(await keyCount(s.m2)).toBeGreaterThan(0);
      for (const id of [s.m0, s.m3]) {
        const row = await messageRow(id);
        expect(row?.ciphertext).not.toBeNull();
        expect(row?.purged_at).toBeNull();
        expect(row?.expires_at).toBeGreaterThan(NOW);
        expect(await keyCount(id)).toBeGreaterThan(0);
      }
      expect((await messageRow(s.m3))?.state).toBe("delivered");
      expect((await messageRow(s.m0))?.state).toBe("read");
    }
  });

  it("expires the claimed requests between the two, either direction, and suppresses their notices", async () => {
    for (const s of [del, blk]) {
      for (const id of [s.reqVO, s.reqOV]) {
        const row = await env.DB.prepare(
          "SELECT state, resolved_at FROM contact_invitation WHERE id = ?1",
        )
          .bind(id)
          .first<{ state: string; resolved_at: number }>();
        expect(row).toEqual({ state: "expired", resolved_at: NOW });
        expect(await notificationState("contact_request", id)).toBe(
          "suppressed",
        );
      }
    }
  });

  it("leaves the read taint and the held sends identical and e-mails nobody", async () => {
    // The two scenarios share the tables: one snapshot after both actions equals the one before.
    const after = await tableSnapshot(TAINT_TABLES);
    expect(after).toBe(before.del);
    expect(testOutbox().length).toBe(outbox);
  });

  it("leaves the other person with the same rows after a delete and after a block", async () => {
    const viewDel = await otherView(del, NOW);
    const viewBlk = await otherView(blk, NOW);
    expect(viewDel).toBe(viewBlk);
    // The comparison is not vacuous: the erased message and the closed requests are in it.
    expect(viewDel).toContain('"expired"');
    expect(viewDel).toContain('"NOW"');
  });

  it("changes nothing the second time and refuses a foreign, a removed and a malformed id", async () => {
    const tables = [
      "contact",
      "message",
      "message_key",
      "contact_invitation",
      "notification",
    ];
    const snapshot = await tableSnapshot(tables);
    for (const [s, mode] of [
      [del, "removed"],
      [blk, "blocked"],
    ] as const) {
      expect(await endContact(env.DB, s.v.id, s.vCt, mode, NOW + 5000)).toEqual(
        { changed: false },
      );
    }
    // The other person's row is removed, and not the viewer's to end.
    expect(
      await endContact(env.DB, del.v.id, del.oCt, "removed", NOW + 1),
    ).toEqual({
      changed: false,
    });
    expect(
      await endContact(env.DB, del.o.id, del.oCt, "blocked", NOW + 1),
    ).toEqual({
      changed: false,
    });
    // Another person's active row, a malformed id, an empty one.
    for (const id of ["ct_short", "", "not-an-id", `ct_${randomId22()}`]) {
      expect(
        await endContact(env.DB, del.v.id, id, "removed", NOW + 1),
      ).toEqual({
        changed: false,
      });
    }
    expect(await tableSnapshot(tables)).toBe(snapshot);
  });

  it("refuses a send in both directions with the exact text of a name that matches nobody, after a delete and after a block", async () => {
    const nobody = await callTool(del.v.token, "send_message", {
      to: "Zorglub Inexistant",
      ...sampleBrief("p5-end-nobody"),
    });
    expect(nobody.isError).toBe(true);
    for (const s of [del, blk]) {
      for (const [from, to] of [
        [s.v, s.o],
        [s.o, s.v],
      ] as const) {
        const refused = await callTool(from.token, "send_message", {
          to: to.name,
          ...sampleBrief(`p5-end-refused-${from.id.slice(-6)}`),
        });
        expect(refused.isError).toBe(true);
        // The first block is the refusal; the last line is the caller's own pending count.
        expect(refused.blocks[0]).toBe(nobody.blocks[0]);
        // The address is another matter since plan 06-07 (UI-SPEC D76): an ex-contact's address is
        // a stranger's, answered exactly like an address nobody owns.
        const stranger = `zorglub-${from.id.slice(-6)}-${Date.now().toString(36)}@relay.invalid`;
        const asStranger = await callTool(from.token, "send_message", {
          to: stranger,
          ...sampleBrief(`p5-end-pair-${from.id.slice(-6)}`),
        });
        const byAddress = await callTool(from.token, "send_message", {
          to: to.email,
          ...sampleBrief(`p5-end-pair-${from.id.slice(-6)}`),
        });
        expect(byAddress.isError).toBe(asStranger.isError);
        expect(
          addressShape(byAddress.blocks[0] ?? "", to.email) ===
            addressShape(asStranger.blocks[0] ?? "", stranger),
        ).toBe(true);
      }
    }
  });

  it("makes both people invisible to find_contacts on either side", async () => {
    for (const s of [del, blk]) {
      for (const [from, to] of [
        [s.v, s.o],
        [s.o, s.v],
      ] as const) {
        for (const query of [to.email, to.name]) {
          const found = await callTool(from.token, "find_contacts", { query });
          expect(found.isError).toBe(false);
          expect(found.structured?.candidates).toEqual([]);
          expect(found.text).not.toContain(to.email);
        }
      }
    }
  });

  it("lets the viewer still open a message accepted before the action", async () => {
    for (const s of [del, blk]) {
      const opened = await openMessage(s.v.token, s.m2);
      expect(opened.isError).toBe(false);
      expect(opened.text).not.toBe(NOT_FOUND);
    }
    // And the erased message answers the uniform text.
    const erased = await openMessage(del.v.token, del.m1);
    expect(erased.text).toContain(NOT_FOUND);
  });

  it("reads a blocked contact with its verified e-mail and the date, never a name", async () => {
    const view = await getContactForOwner(env.DB, blk.vCt, blk.v.id);
    expect(view).toMatchObject({
      id: blk.vCt,
      otherUserId: blk.o.id,
      email: blk.o.email,
      status: "blocked",
      statusAt: NOW,
    });
    expect(await getContactForOwner(env.DB, del.vCt, del.v.id)).toBeNull();
    // The other person's removed row, a foreign viewer, a malformed id.
    expect(await getContactForOwner(env.DB, blk.oCt, blk.o.id)).toBeNull();
    expect(await getContactForOwner(env.DB, blk.vCt, blk.o.id)).toBeNull();
    expect(await getContactForOwner(env.DB, "ct_x", blk.v.id)).toBeNull();
  });

  it("unblocks into removed, dated now, and restores no contact", async () => {
    const later = NOW + 60_000;
    expect(await unblockContact(env.DB, blk.v.id, blk.vCt, later)).toEqual({
      changed: true,
    });
    expect(await contactRow(blk.v.id, blk.o.id)).toMatchObject({
      status: "removed",
      status_at: later,
    });
    const active = await env.DB.prepare(
      `SELECT count(*) AS n FROM contact
        WHERE status = 'active'
          AND ((owner_id = ?1 AND contact_user_id = ?2) OR (owner_id = ?2 AND contact_user_id = ?1))`,
    )
      .bind(blk.v.id, blk.o.id)
      .first<{ n: number }>();
    expect(active?.n).toBe(0);
    // A second unblock, a removed row, the other side's row: nothing.
    expect(await unblockContact(env.DB, blk.v.id, blk.vCt, later + 1)).toEqual({
      changed: false,
    });
    expect(await unblockContact(env.DB, del.v.id, del.vCt, later)).toEqual({
      changed: false,
    });
    expect(await unblockContact(env.DB, blk.o.id, blk.oCt, later)).toEqual({
      changed: false,
    });
    expect(await unblockContact(env.DB, blk.v.id, "ct_x", later)).toEqual({
      changed: false,
    });
  });
});

async function plainUsers(
  prefix: string,
  count: number,
): Promise<{ id: string; email: string; name: string }[]> {
  const users = Array.from({ length: count }, (_, index) => ({
    id: `u_${crypto.randomUUID().replaceAll("-", "")}`,
    email: freshEmail(`${prefix}${index}`),
    name: `Nom Choisi ${index}`,
  }));
  const stamp = new Date().toISOString();
  for (let at = 0; at < users.length; at += 40) {
    await env.DB.batch(
      users.slice(at, at + 40).map((user) =>
        env.DB.prepare(
          `INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt")
           VALUES (?1, ?2, ?3, 1, ?4, ?4)`,
        ).bind(user.id, user.name, user.email, stamp),
      ),
    );
  }
  return users;
}

describe("endContact on an active contact of a plain pair", () => {
  it("does not touch an active row of someone else and unblocks only a blocked row", async () => {
    const [a, b, c] = await plainUsers("p5-end-plain", 3);
    if (!a || !b || !c) {
      throw new Error("no users");
    }
    const { aToB } = await insertContactPair(a.id, b.id);
    // An active row is not unblockable, and a stranger's id ends nothing.
    expect(await unblockContact(env.DB, a.id, aToB, 5000)).toEqual({
      changed: false,
    });
    expect(await endContact(env.DB, c.id, aToB, "removed", 5000)).toEqual({
      changed: false,
    });
    expect(await getContactForOwner(env.DB, aToB, a.id)).toMatchObject({
      status: "active",
      email: b.email,
    });
    // A row without status_at (inserted the old way) reads its creation time.
    const row = await contactRow(a.id, b.id);
    expect(row.status_at).toBeNull();
    expect((await getContactForOwner(env.DB, aToB, a.id))?.statusAt).toBe(
      row.created_at,
    );
    expect(await endContact(env.DB, a.id, aToB, "blocked", 7000)).toEqual({
      changed: true,
    });
    expect(await contactRow(a.id, b.id)).toMatchObject({
      status: "blocked",
      status_at: 7000,
    });
    expect(await contactRow(b.id, a.id)).toMatchObject({
      status: "removed",
      status_at: 7000,
    });
  });
});

describe("listContactsPage sections", () => {
  it("lists active contacts in « contacts » and blocked ones newest first by status time, with the e-mail and no name", async () => {
    const [viewer, ...others] = await plainUsers("p5-end-list", 54);
    if (!viewer) {
      throw new Error("no viewer");
    }
    const stamp = 1_000_000;
    const statements = others.map((other, index) => {
      const blocked = index < 51;
      return env.DB.prepare(
        `INSERT INTO contact (id, owner_id, contact_user_id, status, created_at, status_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
      ).bind(
        `ct_${randomId22()}`,
        viewer.id,
        other.id,
        blocked ? "blocked" : "active",
        stamp,
        blocked ? stamp + index * 10 : null,
      );
    });
    for (let at = 0; at < statements.length; at += 40) {
      await env.DB.batch(statements.slice(at, at + 40));
    }
    const data = await listContactsPage(env.DB, viewer.id, stamp + 5000);
    expect(data.contacts.rows.map((row) => row.email).sort()).toEqual(
      [others[51]?.email, others[52]?.email].sort(),
    );
    expect(data.blocked.rows).toHaveLength(50);
    expect(data.blocked.more).toBe(true);
    // Newest first: the last block (index 50) leads, then 49.
    expect(data.blocked.rows[0]).toMatchObject({
      email: others[50]?.email,
      blockedAt: stamp + 500,
    });
    expect(data.blocked.rows[1]?.email).toBe(others[49]?.email);
    for (const row of data.blocked.rows) {
      expect(Object.keys(row).sort()).toEqual(["blockedAt", "email", "id"]);
      expect(JSON.stringify(row)).not.toContain("Nom Choisi");
    }
    // Nobody blocked: an empty section.
    const nobody = await listContactsPage(
      env.DB,
      (others[51] as { id: string }).id,
      stamp,
    );
    expect(nobody.blocked).toEqual({ rows: [], more: false });
  });
});
