// Contacts that come back, and contacts that do not (plan 05-06, CONT-02, owner decision O2,
// decision P6): a new confirmation reactivates a removed row on both sides with a fresh id and the
// dates of the confirmation, never touches a blocked row, and no message is ever created between
// people who are not both active contacts, even when the contact ends between the resolution and
// the commit or before a held send is confirmed. Contacts are built through the real flow.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  confirmRequest,
  contactFromInvitation,
  endContact,
} from "../src/core/contacts.ts";
import { admitAndCommit } from "../src/core/policy/limits.ts";
import { prepareSend } from "../src/core/send-message.ts";
import { keyringFromEnv } from "../src/vault/vault.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  sampleBrief,
} from "./helpers/phase3.ts";
import { person } from "./helpers/phase3-journey.ts";
import { openMessage, pendingRows } from "./helpers/phase4.ts";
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
  notificationCount,
  sendBrief,
} from "./helpers/phase5.ts";
import { h1Of, post } from "./helpers/signin.ts";

function randomId22(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function activePair(prefix: string) {
  const v = await accountWithClaude(`${prefix}-v`, "Viva Revient");
  const o = await accountWithClaude(`${prefix}-o`, "Oscar Revient");
  await becomeContacts(v, o);
  return { v, o };
}

async function expectActiveBoth(
  v: { id: string },
  o: { id: string },
  link: { id: string },
  oldIds: { vo: string; ov: string },
  since: number,
): Promise<void> {
  const vo = await contactRowOf(v.id, o.id);
  const ov = await contactRowOf(o.id, v.id);
  for (const row of [vo, ov]) {
    expect(row).toMatchObject({ status: "active", invitation_id: link.id });
    expect(row?.created_at).toBeGreaterThanOrEqual(since);
    expect(row?.status_at).toBe(row?.created_at);
  }
  // A new contact id each: the old URL answers nothing.
  expect(vo?.id).not.toBe(oldIds.vo);
  expect(ov?.id).not.toBe(oldIds.ov);
}

async function canTalk(
  a: ClaudeAccount,
  b: ClaudeAccount,
  tag: string,
): Promise<void> {
  for (const [from, to, label] of [
    [a, b, "ab"],
    [b, a, "ba"],
  ] as const) {
    const sent = await sendBrief(from, to.email, `${tag}-${label}`);
    expect(sent.id).toMatch(/^msg_/);
    const found = await callTool(from.token, "find_contacts", {
      query: to.email,
    });
    expect(found.structured?.candidates).toHaveLength(1);
  }
}

describe("a contact that comes back after a delete", () => {
  it("is reactivated on both sides by a link of the person who was deleted", async () => {
    const { v, o } = await activePair("rc-del-a");
    const oldIds = {
      vo: await contactIdOf(v.id, o.id),
      ov: await contactIdOf(o.id, v.id),
    };
    expect(
      (await endContactOnWeb(v, oldIds.vo, "supprimer")).headers.get(
        "Location",
      ),
    ).toBe("/contacts?msg=contact-supprime");
    expect((await contactRowOf(v.id, o.id))?.status).toBe("removed");

    const since = Date.now();
    const link = await becomeContacts(o, v);
    await expectActiveBoth(v, o, link, oldIds, since);
    await canTalk(v, o, "rc-del-a");
    // The old URL of the viewer's contact page answers nothing.
    expect((await fetchPage(`/contacts/${oldIds.vo}`, v)).status).toBe(404);
  });

  it("is reactivated on both sides by a link of the person who deleted", async () => {
    const { v, o } = await activePair("rc-del-b");
    const oldIds = {
      vo: await contactIdOf(v.id, o.id),
      ov: await contactIdOf(o.id, v.id),
    };
    await endContactOnWeb(v, oldIds.vo, "supprimer");
    const since = Date.now();
    const link = await becomeContacts(v, o);
    await expectActiveBoth(v, o, link, oldIds, since);
    await canTalk(v, o, "rc-del-b");
  });

  it("lets a brief sent again the same day create a new message after the old one was closed by the delete", async () => {
    const { v, o } = await activePair("rc-gen");
    const first = await sendBrief(o, v.email, "rc-gen-same");
    await endContactOnWeb(v, await contactIdOf(v.id, o.id), "supprimer");
    expect((await messageRow(first.id))?.state).toBe("expired");
    await becomeContacts(o, v);
    const again = await sendBrief(o, v.email, "rc-gen-same");
    expect(again.id).not.toBe(first.id);
    expect((await messageRow(again.id))?.state).toBe("delivered");
    expect((await messageRow(first.id))?.state).toBe("expired");
  });
});

describe("a contact that comes back after an unblock", () => {
  it("accepts a link created before the block, once unblocked, and reactivates both rows", async () => {
    const { v, o } = await activePair("rc-unb");
    const oldIds = {
      vo: await contactIdOf(v.id, o.id),
      ov: await contactIdOf(o.id, v.id),
    };
    // O's link exists before the block: the block does not close it (UI-SPEC D44).
    const link = await invitationFor(o);
    expect((await endContactOnWeb(v, oldIds.vo, "bloquer")).status).toBe(303);
    // While blocked, V cannot accept it.
    expect(h1Of((await fetchPage(link.path, v)).html)).toBe(
      "Vous avez bloqué cette personne",
    );
    expect((await endContactOnWeb(v, oldIds.vo, "debloquer")).status).toBe(303);
    expect(h1Of((await fetchPage(link.path, v)).html)).toBe(
      "Invitation à devenir contact",
    );
    const since = Date.now();
    expect((await claim(v, link.path)).headers.get("Location")).toBe(
      "/contacts?msg=invitation-acceptee",
    );
    expect((await confirmOnWeb(o, link.id)).headers.get("Location")).toBe(
      "/contacts?msg=contact-confirme",
    );
    await expectActiveBoth(v, o, link, oldIds, since);
    await canTalk(v, o, "rc-unb");
  });
});

describe("a block is never undone by a confirmation", () => {
  async function crafted(
    inviterId: string,
    inviteeId: string,
  ): Promise<string> {
    const id = `inv_${randomId22()}`;
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO contact_invitation
         (id, inviter_id, token_hash, state, invitee_id, created_at, expires_at, claimed_at)
       VALUES (?1, ?2, ?3, 'claimed', ?4, ?5, ?6, ?5)`,
    )
      .bind(
        id,
        inviterId,
        [...crypto.getRandomValues(new Uint8Array(32))]
          .map((byte) => byte.toString(16).padStart(2, "0"))
          .join(""),
        inviteeId,
        now - 1000,
        now + 86_400_000,
      )
      .run();
    return id;
  }

  it("refuses to confirm a request between two people one of whom blocked the other, in either direction", async () => {
    const { v, o } = await activePair("rc-blk");
    await endContactOnWeb(v, await contactIdOf(v.id, o.id), "bloquer");
    const before = {
      vo: await contactRowOf(v.id, o.id),
      ov: await contactRowOf(o.id, v.id),
    };
    expect(before.vo?.status).toBe("blocked");
    expect(before.ov?.status).toBe("removed");
    for (const [inviter, invitee] of [
      [v, o],
      [o, v],
    ] as const) {
      const id = await crafted(inviter.id, invitee.id);
      expect(await confirmRequest(env.DB, id, inviter.id, Date.now())).toEqual({
        changed: false,
        notificationId: null,
      });
      expect(await invitationRow(id)).toMatchObject({
        state: "claimed",
        resolved_at: null,
      });
      expect(await notificationCount(id)).toBe(0);
    }
    expect(await contactRowOf(v.id, o.id)).toEqual(before.vo);
    expect(await contactRowOf(o.id, v.id)).toEqual(before.ov);
  });

  it("leaves a blocked row blocked when the pair statement runs on a confirmed invitation, and only reactivates a removed row", async () => {
    const a = await person("rc-stmt-a", "Alice Statement");
    const b = await person("rc-stmt-b", "Bob Statement");
    const invId = `inv_${randomId22()}`;
    const T = Date.now() + 5000;
    await env.DB.prepare(
      `INSERT INTO contact_invitation
         (id, inviter_id, token_hash, state, invitee_id, created_at, expires_at, claimed_at, resolved_at)
       VALUES (?1, ?2, ?3, 'confirmed', ?4, ?5, ?6, ?5, ?7)`,
    )
      .bind(
        invId,
        a.id,
        [...crypto.getRandomValues(new Uint8Array(32))]
          .map((byte) => byte.toString(16).padStart(2, "0"))
          .join(""),
        b.id,
        T - 1000,
        T + 86_400_000,
        T,
      )
      .run();
    const abId = `ct_${randomId22()}`;
    const baId = `ct_${randomId22()}`;
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO contact (id, owner_id, contact_user_id, status, created_at, status_at)
         VALUES (?1, ?2, ?3, 'blocked', 1000, 2000)`,
      ).bind(abId, a.id, b.id),
      env.DB.prepare(
        `INSERT INTO contact (id, owner_id, contact_user_id, status, created_at, status_at)
         VALUES (?1, ?2, ?3, 'removed', 1000, 2000)`,
      ).bind(baId, b.id, a.id),
    ]);
    // Over the blocked row: nothing changes.
    const blockedRun = await contactFromInvitation(
      env.DB,
      "inviter_to_invitee",
      `ct_${randomId22()}`,
      invId,
      a.id,
      T,
    ).run();
    expect(blockedRun.meta.changes).toBe(0);
    expect(await contactRowOf(a.id, b.id)).toEqual({
      id: abId,
      status: "blocked",
      status_at: 2000,
      created_at: 1000,
      invitation_id: null,
    });
    // Over the removed row: reactivated with a fresh id and the dates of the confirmation.
    const freshId = `ct_${randomId22()}`;
    const removedRun = await contactFromInvitation(
      env.DB,
      "invitee_to_inviter",
      freshId,
      invId,
      a.id,
      T,
    ).run();
    expect(removedRun.meta.changes).toBe(1);
    expect(await contactRowOf(b.id, a.id)).toEqual({
      id: freshId,
      status: "active",
      status_at: T,
      created_at: T,
      invitation_id: invId,
    });
    // Over an active row: left as it is (the repeat behaviour of phase 3).
    const repeat = await contactFromInvitation(
      env.DB,
      "invitee_to_inviter",
      `ct_${randomId22()}`,
      invId,
      a.id,
      T,
    ).run();
    expect(repeat.meta.changes).toBe(0);
    expect((await contactRowOf(b.id, a.id))?.id).toBe(freshId);
    // An invitation that is not confirmed at that time writes nothing at all.
    const stranger = await person("rc-stmt-c", "Chloe Statement");
    const none = await contactFromInvitation(
      env.DB,
      "inviter_to_invitee",
      `ct_${randomId22()}`,
      invId,
      stranger.id,
      T,
    ).run();
    expect(none.meta.changes).toBe(0);
  });
});

async function quota(userId: string): Promise<string> {
  const rows = await env.DB.prepare(
    `SELECT key, window_start, count FROM rate_bucket
      WHERE key LIKE ?1 AND count > 0 ORDER BY key, window_start`,
  )
    .bind(`u:${userId}:%`)
    .all();
  return JSON.stringify(rows.results);
}

describe("no message between people who are no longer active contacts", () => {
  it("answers the unknown-recipient refusal when the contact ends between the resolution and the commit, and writes nothing", async () => {
    const { v, o } = await activePair("rc-race");
    const ring = await keyringFromEnv(env);
    const deps = { db: env.DB, ring, senderId: o.id };
    const source = sampleBrief("rc-race");
    const prepared = await prepareSend(deps, {
      to: v.email,
      brief: {
        title: String(source.title),
        objective: String(source.objective),
        context: String(source.context),
        decisions: String(source.decisions),
        constraints: String(source.constraints),
        openQuestions: String(source.open_questions),
      },
    });
    if (!prepared.ok) {
      throw new Error("prepare refused");
    }
    const quotaBefore = await quota(o.id);
    const vCt = await contactIdOf(v.id, o.id);
    let ended = false;
    const racing = new Proxy(env.DB, {
      get(target, property) {
        if (property === "batch") {
          return async (statements: D1PreparedStatement[]) => {
            if (!ended) {
              ended = true;
              expect(
                (await endContact(env.DB, v.id, vCt, "removed", Date.now()))
                  .changed,
              ).toBe(true);
            }
            return target.batch(statements);
          };
        }
        const value = Reflect.get(target, property);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const outcome = await admitAndCommit(
      { ...deps, db: racing },
      prepared.prepared,
    );
    expect(ended).toBe(true);
    expect(outcome).toEqual({
      kind: "committed",
      result: { ok: false, reason: "unknown_recipient" },
    });
    expect(await countRows("message", "sender_id = ?1", [o.id])).toBe(0);
    expect(
      await countRows("credit_ledger", "user_id = ?1 AND kind = 'send'", [
        o.id,
      ]),
    ).toBe(0);
    expect(
      await countRows(
        "notification",
        "actor_id = ?1 AND kind = 'message_received'",
        [o.id],
      ),
    ).toBe(0);
    expect(await countRows("send_fanout", "sender = ?1", [o.id])).toBe(0);
    expect(
      await countRows("message_key", "message_id = ?1", [
        prepared.prepared.messageId,
      ]),
    ).toBe(0);
    expect(await quota(o.id)).toBe(quotaBefore);
  });

  it("closes a held send whose contact ended before it was confirmed: 409, and no message", async () => {
    const v = await accountWithClaude("rc-held-v", "Viva Retenue");
    const o = await accountWithClaude("rc-held-o", "Oscar Retenu");
    await becomeContacts(v, o);
    // O reads a message of V, which taints O: O's next send is held for a human decision.
    const read = await sendBrief(v, o.email, "rc-held-read");
    expect(
      (await post(`/messages/${read.id}/accepter`, {}, { cookie: o.cookie }))
        .status,
    ).toBe(303);
    expect((await openMessage(o.token, read.id)).isError).toBe(false);
    const held = await callTool(o.token, "send_message", {
      to: v.email,
      ...sampleBrief("rc-held-send"),
    });
    expect(held.isError).toBe(false);
    const pending = (await pendingRows(o.id)).filter(
      (row) => row.status === "pending",
    );
    expect(pending).toHaveLength(1);
    const pendingId = String(pending[0]?.id);

    await endContactOnWeb(v, await contactIdOf(v.id, o.id), "supprimer");
    const before = await countRows("message", "sender_id = ?1", [o.id]);
    const refused = await post(
      `/confirmer/${pendingId}/envoyer`,
      {},
      { cookie: o.cookie },
    );
    expect(refused.status).toBe(409);
    expect(h1Of(await refused.text())).toBe("Cet envoi ne peut plus partir");
    expect(await countRows("message", "sender_id = ?1", [o.id])).toBe(before);
  });
});
