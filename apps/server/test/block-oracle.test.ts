// The block oracle and the gate-6 proofs (plan 05-06, CONT-02, UI-SPEC D44, gate 6, decisions P6 and
// P12): after a delete and after a block of identical pairs, the other person can read exactly the
// same things until the viewer acts; their new invitation and their claim look unanswered in both
// cases; a refused send costs what an unknown name costs; an erased message renders like one that
// ran out; messages the blocker sent before the block stay with the blocked person; nobody is
// e-mailed. Every case runs on fresh, identical pairs built through the real flow and the real tool.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { LIMITS, windowStart } from "../src/core/policy/limits.ts";
import { testOutbox } from "../src/email/sender.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  sampleBrief,
} from "./helpers/phase3.ts";
import { openMessage, tableSnapshot } from "./helpers/phase4.ts";
import {
  becomeContacts,
  claim,
  confirmOnWeb,
  contactIdOf,
  contactRowOf,
  endContactOnWeb,
  fetchPage,
  invitationFor,
  invitationRow,
  messageRow,
  normaliseForCompare,
  otherPersonView,
  recallOnWeb,
  sectionRows,
  sendBrief,
} from "./helpers/phase5.ts";
import { addressShape } from "./helpers/phase6.ts";
import { decode, h1Of, post } from "./helpers/signin.ts";

type Mode = "del" | "blk";

interface Pair {
  mode: Mode;
  prefix: string;
  v: ClaudeAccount;
  o: ClaudeAccount;
  // O → V, delivered and undecided: erased by the end of the contact.
  m1: string;
  // O → V, accepted by V.
  m2: string;
  // V → O, accepted by O and opened by O's Claude (O is tainted).
  m0: string;
  // V → O, delivered.
  m3: string;
  // A request V received (O claimed V's link) and a request O received (V claimed O's link).
  reqVO: string;
  reqOV: string;
  // The moment of the action, as the viewer's row records it.
  at: number;
}

// The same scenario for both modes, up to the action. Both people have read a message of the
// other (both are tainted) and each has two held sends waiting.
async function buildPair(mode: Mode, prefix: string): Promise<Pair> {
  const v = await accountWithClaude(`${prefix}-v`, "Viva Spectatrice");
  const o = await accountWithClaude(`${prefix}-o`, "Oscar Autre");
  const l1 = await invitationFor(v);
  const l2 = await invitationFor(v);
  const l3 = await invitationFor(o);
  for (const link of [l1, l2]) {
    expect((await claim(o, link.path)).status).toBe(303);
  }
  expect((await claim(v, l3.path)).status).toBe(303);
  expect((await confirmOnWeb(v, l1.id)).status).toBe(303);

  const m1 = (await sendBrief(o, v.email, `${prefix}-M1`)).id;
  const m2 = (await sendBrief(o, v.email, `${prefix}-M2`)).id;
  expect(
    (await post(`/messages/${m2}/accepter`, {}, { cookie: v.cookie })).status,
  ).toBe(303);
  const m0 = (await sendBrief(v, o.email, `${prefix}-M0`)).id;
  expect(
    (await post(`/messages/${m0}/accepter`, {}, { cookie: o.cookie })).status,
  ).toBe(303);
  const m3 = (await sendBrief(v, o.email, `${prefix}-M3`)).id;
  // Both Claudes read: both are tainted, and the next sends are held for a human.
  expect((await openMessage(o.token, m0)).isError).toBe(false);
  expect((await openMessage(v.token, m2)).isError).toBe(false);
  for (const [from, to] of [
    [o, v],
    [v, o],
  ] as const) {
    for (const tag of ["HELD1", "HELD2"]) {
      const held = await callTool(from.token, "send_message", {
        to: to.email,
        ...sampleBrief(`${prefix}-${tag}`),
      });
      expect(held.isError).toBe(false);
      expect(held.structured?.status).toBe("pending");
    }
  }
  const vCt = await contactIdOf(v.id, o.id);
  const pair: Pair = {
    mode,
    prefix,
    v,
    o,
    m1,
    m2,
    m0,
    m3,
    reqVO: l2.id,
    reqOV: l3.id,
    at: 0,
  };
  const acted = await endContactOnWeb(
    v,
    vCt,
    mode === "del" ? "supprimer" : "bloquer",
  );
  expect(acted.status).toBe(303);
  pair.at = (await contactRowOf(v.id, o.id))?.status_at as number;
  return pair;
}

// Where two views first differ, with some context: an empty string when they are equal. A readable
// failure instead of a diff of two whole pages.
function diffOf(a: string, b: string): string {
  if (a === b) {
    return "";
  }
  let at = 0;
  while (a[at] === b[at]) {
    at += 1;
  }
  const around = (text: string) => text.slice(Math.max(0, at - 160), at + 160);
  return `first difference at ${at}\nA: ${around(a)}\nB: ${around(b)}`;
}

function viewOf(pair: Pair, extra: Record<string, string> = {}) {
  return otherPersonView(pair.o, pair.v, pair.at, {
    [pair.prefix]: "{p}",
    ...extra,
  });
}

// The two pairs are built once: every case reads them, the cases that act on them say so.
const built: { del?: Pair; blk?: Pair } = {};
async function pairs(): Promise<{ del: Pair; blk: Pair }> {
  built.del ??= await buildPair("del", "p5-or-del");
  built.blk ??= await buildPair("blk", "p5-or-blk");
  return { del: built.del, blk: built.blk };
}

describe("1. indistinguishability: what the other person can read", () => {
  it("is the same after a delete and after a block, and the comparison is not empty", async () => {
    const { del, blk } = await pairs();
    const viewDel = await viewOf(del);
    const viewBlk = await viewOf(blk);
    expect(diffOf(viewDel, viewBlk)).toBe("");
    // Not vacuous: the closed messages, the closed requests, the pages and the tool answers are in it.
    for (const needle of [
      '"state":"expired"',
      '"statusAt":"ACTION"',
      "Effacé",
      '"listSent"',
    ]) {
      expect(viewDel).toContain(needle);
    }
    expect(viewDel.length).toBeGreaterThan(5000);
    // Positive control: the viewer's own side does differ, so a difference would be seen.
    const vDel = (await fetchPage("/contacts", del.v)).html;
    const vBlk = (await fetchPage("/contacts", blk.v)).html;
    expect(vDel).not.toContain("Contacts bloqués");
    expect(vBlk).toContain("Contacts bloqués");
    expect((await contactRowOf(del.v.id, del.o.id))?.status).toBe("removed");
    expect((await contactRowOf(blk.v.id, blk.o.id))?.status).toBe("blocked");
  });
});

// The arrival e-mail of a send is dispatched after the answer: wait until the outbox stops moving.
async function settledOutbox(): Promise<number> {
  let last = -1;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const length = testOutbox().length;
    if (length === last) {
      return length;
    }
    last = length;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  return last;
}

describe("6. no e-mail for a delete, a block or an unblock", () => {
  it("e-mails nobody and adds no notification row", async () => {
    const a = await accountWithClaude("p5-or-mail-a", "Anne Courrier");
    const b = await accountWithClaude("p5-or-mail-b", "Bruno Courrier");
    const c = await accountWithClaude("p5-or-mail-c", "Chloe Courrier");
    await becomeContacts(a, b);
    await becomeContacts(a, c);
    await sendBrief(b, a.email, "p5-or-mail-1");
    const outbox = await settledOutbox();
    const notifications = await tableSnapshot(["notification"]);
    expect(
      (await endContactOnWeb(a, await contactIdOf(a.id, b.id), "supprimer"))
        .status,
    ).toBe(303);
    expect(
      (await endContactOnWeb(a, await contactIdOf(a.id, c.id), "bloquer"))
        .status,
    ).toBe(303);
    expect(
      (await endContactOnWeb(a, await contactIdOf(a.id, c.id), "debloquer"))
        .status,
    ).toBe(303);
    expect(await settledOutbox()).toBe(outbox);
    // No notification row was added: the batch only suppresses rows that already existed.
    const after = JSON.parse(await tableSnapshot(["notification"])) as {
      notification: unknown[];
    };
    const before = JSON.parse(notifications) as { notification: unknown[] };
    expect(after.notification).toHaveLength(before.notification.length);
    // Positive control: a real arrival does grow the outbox, so the equality above is not blind.
    const d = await accountWithClaude("p5-or-mail-d", "Dora Courrier");
    await becomeContacts(a, d);
    await settledOutbox();
    const withD = await settledOutbox();
    await sendBrief(d, a.email, "p5-or-mail-d1");
    expect(await settledOutbox()).toBeGreaterThan(withD);
  });
});

describe("3. send order: a refused send costs what an unknown name costs", () => {
  async function seedCaps(sender: ClaudeAccount, target: ClaudeAccount) {
    const now = Date.now();
    const rows: [string, number, number][] = [
      [
        `u:${sender.id}:send:hour`,
        windowStart(now, "hour"),
        LIMITS.sendsPerHour - 1,
      ],
      [
        `u:${sender.id}:send:day`,
        windowStart(now, "day"),
        LIMITS.sendsPerDay - 1,
      ],
      [
        `u:${sender.id}:to:${target.id}:day`,
        windowStart(now, "day"),
        LIMITS.sendsPerRecipientPerDay - 1,
      ],
    ];
    const day = windowStart(now, "day");
    const existing = await env.DB.prepare(
      "SELECT count(*) AS n FROM send_fanout WHERE sender = ?1 AND day = ?2",
    )
      .bind(sender.id, day)
      .first<{ n: number }>();
    // The distinct-recipient cap one below its limit, whatever the sends of the scenario added.
    const fakes = LIMITS.distinctRecipientsPerDay - 1 - (existing?.n ?? 0);
    await env.DB.batch([
      ...rows.map(([key, start, count]) =>
        env.DB.prepare(
          `INSERT INTO rate_bucket (key, window_start, count) VALUES (?1, ?2, ?3)
           ON CONFLICT (key, window_start) DO UPDATE SET count = excluded.count`,
        ).bind(key, start, count),
      ),
      ...Array.from({ length: Math.max(0, fakes) }, (_, index) =>
        env.DB.prepare(
          "INSERT OR IGNORE INTO send_fanout (sender, day, recipient) VALUES (?1, ?2, ?3)",
        ).bind(sender.id, day, `fake-${index}`),
      ),
    ]);
  }

  // Everything a send could write apart from the per-grant call bucket. `heldExcluded` leaves out
  // what a held send writes by design (its request, its notice, its slot of the hourly bucket).
  async function costState(heldExcluded = false): Promise<string> {
    const buckets = await env.DB.prepare(
      `SELECT key, window_start, count FROM rate_bucket
        WHERE key NOT LIKE 'g:%'${heldExcluded ? " AND key NOT LIKE '%:pending:hour'" : ""}
        ORDER BY key, window_start`,
    ).all();
    return JSON.stringify({
      buckets: buckets.results,
      tables: await tableSnapshot([
        "send_fanout",
        "message",
        "credit_ledger",
        ...(heldExcluded ? [] : ["pending_send", "notification"]),
      ]),
    });
  }

  // What a held send to an address costs the sender: the counts of its held requests and notices,
  // the slots of its hourly bucket, and a snapshot of everything else a send could write.
  async function heldCost(from: ClaudeAccount, address: string) {
    const count = async (sql: string, ...binds: unknown[]) =>
      Number(
        (
          await env.DB.prepare(sql)
            .bind(...binds)
            .first<{ n: number | null }>()
        )?.n ?? 0,
      );
    const read = async () => ({
      requests: await count(
        "SELECT count(*) AS n FROM pending_send WHERE user_id = ?1",
        from.id,
      ),
      notices: await count(
        "SELECT count(*) AS n FROM notification WHERE user_id = ?1 AND kind = 'send_pending'",
        from.id,
      ),
      slots: await count(
        "SELECT coalesce(sum(count), 0) AS n FROM rate_bucket WHERE key = ?1",
        `u:${from.id}:pending:hour`,
      ),
      elsewhere: await costState(true),
    });
    // The held requests to an address that earlier cases left (and this call leaves) are dropped, so
    // the open cap of three answers the same to both addresses.
    const dropHeld = () =>
      env.DB.batch([
        env.DB.prepare(
          `DELETE FROM notification WHERE user_id = ?1 AND kind = 'send_pending'
              AND ref_id IN (SELECT id FROM pending_send WHERE user_id = ?1 AND invitee_hmac IS NOT NULL)`,
        ).bind(from.id),
        env.DB.prepare(
          "DELETE FROM pending_send WHERE user_id = ?1 AND invitee_hmac IS NOT NULL",
        ).bind(from.id),
      ]);
    await dropHeld();
    const before = await read();
    const callsBefore = await callBucket();
    const call = await callTool(from.token, "send_message", {
      to: address,
      ...sampleBrief("p5-or-held"),
    });
    const after = await read();
    const calls = (await callBucket()) - callsBefore;
    await dropHeld();
    return {
      call,
      calls,
      cost: {
        requests: after.requests - before.requests,
        notices: after.notices - before.notices,
        slots: after.slots - before.slots,
        elsewhere: after.elsewhere === before.elsewhere,
      },
    };
  }

  async function callBucket(): Promise<number> {
    const row = await env.DB.prepare(
      "SELECT COALESCE(SUM(count), 0) AS n FROM rate_bucket WHERE key LIKE 'g:%'",
    ).first<{ n: number }>();
    return row?.n ?? 0;
  }

  it("writes nothing and moves only the per-grant call bucket by one, to a deleted, a blocked and from a blocked person", async () => {
    const { del, blk } = await pairs();
    for (const pair of [del, blk]) {
      await seedCaps(pair.v, pair.o);
      await seedCaps(pair.o, pair.v);
    }
    for (const pair of [del, blk]) {
      for (const [from, to] of [
        [pair.v, pair.o],
        [pair.o, pair.v],
      ] as const) {
        const nobodyBefore = await callBucket();
        const nobody = await callTool(from.token, "send_message", {
          to: "Zorglub Inexistant",
          ...sampleBrief("p5-or-nobody"),
        });
        expect(nobody.isError).toBe(true);
        expect((await callBucket()) - nobodyBefore).toBe(1);
        // The address of the ex-contact is a stranger's since plan 06-07 (UI-SPEC D76): it is
        // answered, and costs, exactly what an address nobody owns does. Both senders are tainted
        // here, so since plan 06-09 both addresses are held for the human: one request, one notice
        // and one slot of the hourly bucket each, and nothing else anywhere (no message, no ledger
        // line, no unit of the send caps). The name keeps the phase-5 refusal of a name that
        // matches nobody, which costs nothing.
        const strangerAddress = `zorglub-${pair.mode}-${Date.now().toString(36)}@relay.invalid`;
        const stranger = await heldCost(from, strangerAddress);
        const exContact = await heldCost(from, to.email);
        expect(exContact.call.isError).toBe(stranger.call.isError);
        expect(stranger.call.structured?.status).toBe("pending");
        expect(
          addressShape(exContact.call.blocks[0] ?? "", to.email) ===
            addressShape(stranger.call.blocks[0] ?? "", strangerAddress),
        ).toBe(true);
        expect(exContact.cost).toEqual(stranger.cost);
        expect(stranger.cost.requests).toBe(1);
        expect(stranger.cost.elsewhere).toBe(true);
        expect(exContact.calls - stranger.calls).toBe(0);
        expect(stranger.calls).toBe(1);
        // The name keeps the refusal of a name that matches nobody and writes nothing.
        const before = await costState();
        const calls = await callBucket();
        const refused = await callTool(from.token, "send_message", {
          to: to.name,
          ...sampleBrief(`p5-or-refused-${pair.mode}`),
        });
        expect(refused.isError).toBe(true);
        expect(refused.blocks[0]).toBe(nobody.blocks[0]);
        expect(await costState()).toBe(before);
        // Exactly what an unknown name costs: the one call of the grant.
        expect((await callBucket()) - calls).toBe(1);
      }
    }
    // Positive control: a send that is not refused does write something the snapshot sees (a held
    // send, the sender being tainted), so an equal snapshot above is not an empty comparison.
    const w = await accountWithClaude("p5-or-ctl-w", "Wanda Controle");
    await becomeContacts(blk.v, w);
    const untouched = await costState();
    const held = await callTool(blk.v.token, "send_message", {
      to: w.email,
      ...sampleBrief("p5-or-ctl"),
    });
    expect(held.structured?.status).toBe("pending");
    expect(await costState()).not.toBe(untouched);
  });
});

describe("4. erasure parity: a message closed by the action and one that ran out", () => {
  it("render the same fact and the same sentence on /envois/:id", async () => {
    for (const mode of ["del", "blk"] as const) {
      const v = await accountWithClaude(
        `p5-or-er-${mode}-v`,
        "Viva Effacement",
      );
      const o = await accountWithClaude(
        `p5-or-er-${mode}-o`,
        "Oscar Effacement",
      );
      await becomeContacts(v, o);
      const closed = (await sendBrief(o, v.email, `p5-or-er-${mode}-A`)).id;
      const ran = (await sendBrief(o, v.email, `p5-or-er-${mode}-B`)).id;
      // The second one ran out on its own: past its expiry, still stored as it was (read-time rule).
      await env.DB.prepare("UPDATE message SET expires_at = ?2 WHERE id = ?1")
        .bind(ran, Date.now() - 1000)
        .run();
      expect(
        (
          await endContactOnWeb(
            v,
            await contactIdOf(v.id, o.id),
            mode === "del" ? "supprimer" : "bloquer",
          )
        ).status,
      ).toBe(303);
      expect((await messageRow(closed))?.ciphertext).toBeNull();
      expect((await messageRow(ran))?.ciphertext).not.toBeNull();
      const tokens = {
        [v.email]: "{viewer}",
        [o.email]: "{other}",
        [`p5-or-er-${mode}-A`]: "{canary}",
        [`p5-or-er-${mode}-B`]: "{canary}",
        [closed]: "{msg}",
        [ran]: "{msg}",
      };
      const render = async (id: string) => {
        const got = await fetchPage(`/envois/${id}`, o);
        expect(got.status).toBe(200);
        return normaliseForCompare(
          got.html
            .replace(/<time[^>]*>[^<]*<\/time>/g, "<time/>")
            .replace(/\b[0-9a-f]{64}\b/g, "{sha}"),
          tokens,
        );
      };
      const closedPage = await render(closed);
      const ranPage = await render(ran);
      expect(closedPage).toBe(ranPage);
      const text = decode(closedPage.replace(/<[^>]+>/g, " "));
      expect(text).toContain("Effacé");
      expect(text).toContain("Expiré");
      // Positive control: a message still open, to someone who is still a contact, reads otherwise.
      const w = await accountWithClaude(
        `p5-or-er-${mode}-w`,
        "Wanda Effacement",
      );
      await becomeContacts(o, w);
      const open = (await sendBrief(o, w.email, `p5-or-er-${mode}-C`)).id;
      const openPage = await fetchPage(`/envois/${open}`, o);
      expect(openPage.status).toBe(200);
      expect(decode(openPage.html.replace(/<[^>]+>/g, " "))).not.toContain(
        "Effacé",
      );
    }
  });
});

describe("5. messages sent before the block stay with the blocked person", () => {
  it("can still be accepted or refused by them, their outcome is seen by the blocker, and they can still be recalled", async () => {
    const v = await accountWithClaude("p5-or-pre-v", "Viva Avant");
    const o = await accountWithClaude("p5-or-pre-o", "Oscar Avant");
    await becomeContacts(v, o);
    const a = (await sendBrief(v, o.email, "p5-or-pre-A")).id;
    const b = (await sendBrief(v, o.email, "p5-or-pre-B")).id;
    const c = (await sendBrief(v, o.email, "p5-or-pre-C")).id;
    expect(
      (await endContactOnWeb(v, await contactIdOf(v.id, o.id), "bloquer"))
        .status,
    ).toBe(303);
    // The blocker's messages are untouched by the block.
    for (const id of [a, b, c]) {
      const row = await messageRow(id);
      expect(row?.state).toBe("delivered");
      expect(row?.ciphertext).not.toBeNull();
    }
    // The blocked person decides on them.
    expect(
      (await post(`/messages/${a}/accepter`, {}, { cookie: o.cookie })).status,
    ).toBe(303);
    expect((await messageRow(a))?.state).toBe("accepted");
    expect(
      (await post(`/messages/${b}/refuser`, {}, { cookie: o.cookie })).status,
    ).toBe(303);
    expect((await messageRow(b))?.state).toBe("refused");
    // The blocker sees both outcomes.
    const seenA = await fetchPage(`/envois/${a}`, v);
    const seenB = await fetchPage(`/envois/${b}`, v);
    expect(decode(seenA.html.replace(/<[^>]+>/g, " "))).toContain("Accepté le");
    expect(decode(seenB.html.replace(/<[^>]+>/g, " "))).toContain("Refusé le");
    // And recalls the accepted one and the undecided one while Claude has not got them.
    for (const id of [a, c]) {
      const recalled = await recallOnWeb(v, id);
      expect(recalled.status).toBe(303);
      expect((await messageRow(id))?.state).toBe("recalled");
      expect((await messageRow(id))?.ciphertext).toBeNull();
    }
    // Positive control: a message already refused cannot be recalled.
    expect((await recallOnWeb(v, b)).status).toBe(303);
    expect((await messageRow(b))?.state).toBe("refused");
  });
});

interface Links {
  oLink: { id: string; path: string };
  vLink: { id: string; path: string };
  ctrl: { id: string; path: string };
}

describe("2. re-contact, route (a): a new link and a claim of the other person", () => {
  const links: Partial<Record<Mode, Links>> = {};

  it("look the same to them after a delete and after a block, until the viewer acts", async () => {
    const { del, blk } = await pairs();
    for (const pair of [del, blk]) {
      // The other person invites the viewer, and claims a link the viewer created for them.
      const oLink = await invitationFor(pair.o);
      const vLink = await invitationFor(pair.v);
      const ctrl = await invitationFor(pair.v);
      const mails = testOutbox().filter(
        (mail) => mail.to === pair.o.email,
      ).length;
      const claimed = await claim(pair.o, vLink.path);
      expect(claimed.headers.get("Location")).toBe(
        "/contacts?msg=invitation-acceptee",
      );
      expect(
        testOutbox().filter((mail) => mail.to === pair.o.email).length,
      ).toBe(mails);
      links[pair.mode] = { oLink, vLink, ctrl };
    }
    expect(diffOf(await viewOf(del), await viewOf(blk))).toBe("");
    // Their /contacts: the link is « Pas encore utilisé », the claim « En attente de confirmation ».
    for (const pair of [del, blk]) {
      const contacts = await fetchPage("/contacts", pair.o);
      const waiting = sectionRows(contacts.html, "Invitations en attente");
      expect(waiting.join("")).toContain("Pas encore utilisé");
      const accepted = sectionRows(contacts.html, "Invitations acceptées");
      expect(accepted).toHaveLength(1);
      expect(accepted[0]).toContain("En attente de confirmation");
    }
    // Positive control: the claim is stored differently on the viewer's side, which is the point.
    expect(
      (await invitationRow((links.del as Links).vLink.id))?.silenced_at,
    ).toBeNull();
    expect(
      (await invitationRow((links.blk as Links).vLink.id))?.silenced_at,
    ).not.toBeNull();
  });

  it("then differ for the viewer only: a block cannot accept or confirm, a delete can", async () => {
    const { del, blk } = await pairs();
    const b = links.blk as Links;
    const d = links.del as Links;

    // Block: the other person's link shows the blocked page and nothing is written.
    const blockedLanding = await fetchPage(b.oLink.path, blk.v);
    expect(blockedLanding.status).toBe(200);
    expect(h1Of(blockedLanding.html)).toBe("Vous avez bloqué cette personne");
    const tables = ["contact_invitation", "contact", "notification"];
    const snapshot = await tableSnapshot(tables);
    for (const action of ["accepter", "refuser"] as const) {
      const answered = await post(
        `${b.oLink.path}/${action}`,
        {},
        { cookie: blk.v.cookie },
      );
      expect(h1Of(await answered.text())).toBe(
        "Vous avez bloqué cette personne",
      );
    }
    expect(await tableSnapshot(tables)).toBe(snapshot);
    expect((await invitationRow(b.oLink.id))?.state).toBe("open");
    // The viewer sees no request, and the claimed link renders exactly like the unused control.
    const blkContacts = await fetchPage("/contacts", blk.v);
    expect(blkContacts.text).not.toContain("Demandes à confirmer");
    const waiting = sectionRows(blkContacts.html, "Invitations en attente");
    expect(waiting).toHaveLength(2);
    expect(waiting[0]).toBe(waiting[1]);
    expect(waiting[0]).toContain("Pas encore utilisé");
    expect(
      (
        await post(
          `/contacts/demandes/${b.vLink.id}/confirmer`,
          {},
          { cookie: blk.v.cookie },
        )
      ).headers.get("Location"),
    ).toBe("/contacts");
    expect((await invitationRow(b.vLink.id))?.state).toBe("claimed");
    expect((await contactRowOf(blk.v.id, blk.o.id))?.status).toBe("blocked");
    expect((await contactRowOf(blk.o.id, blk.v.id))?.status).toBe("removed");

    // Delete: the same link opens the normal landing, the claim is a request, both can be answered.
    const deletedLanding = await fetchPage(d.oLink.path, del.v);
    expect(h1Of(deletedLanding.html)).toBe("Invitation à devenir contact");
    expect((await claim(del.v, d.oLink.path)).headers.get("Location")).toBe(
      "/contacts?msg=invitation-acceptee",
    );
    const delContacts = await fetchPage("/contacts", del.v);
    expect(sectionRows(delContacts.html, "Demandes à confirmer")).toHaveLength(
      1,
    );
    expect(
      (await confirmOnWeb(del.v, d.vLink.id)).headers.get("Location"),
    ).toBe("/contacts?msg=contact-confirme");
    expect((await contactRowOf(del.v.id, del.o.id))?.status).toBe("active");
    expect((await contactRowOf(del.o.id, del.v.id))?.status).toBe("active");
  });
});
