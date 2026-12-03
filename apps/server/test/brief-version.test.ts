// Versions of a brief, sender side (plan 10-06, BRIEF-01, decisions F1, G7-G10, G19): prepareVersion
// (eligibility, one uniform refusal), the commit with the version link re-checked inside the INSERT,
// the hold, then send_brief_version and the /confirmer variant.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { readAccepted } from "../src/core/messages.ts";
import { getPendingView, holdSend } from "../src/core/policy/egress.ts";
import { LIMITS } from "../src/core/policy/limits.ts";
import { commitSend } from "../src/core/send-message.ts";
import { threadFor } from "../src/core/thread.ts";
import { prepareVersion } from "../src/core/version.ts";
import { countRows } from "./helpers/phase3.ts";
import { ringOf } from "./helpers/phase8.ts";
import {
  briefPair,
  committedBrief,
  committedVersion,
  plainBrief,
  versionRow,
  withActions,
} from "./helpers/phase10.ts";

async function depsOf(senderId: string) {
  return { db: env.DB, ring: await ringOf(), senderId };
}

async function messageCount(): Promise<number> {
  return countRows("message", "1 = 1", []);
}

describe("eligibility", () => {
  it("accepts the sender's own delivered, accepted and read brief and gives the recipient of the previous version", async () => {
    for (const state of ["delivered", "accepted", "read"] as const) {
      const { a, b } = await briefPair(`v6-ok-${state}`);
      const first = await committedBrief(a, b, {
        brief: plainBrief(`ok-${state}`),
      });
      if (state !== "delivered") {
        await env.DB.prepare(
          "UPDATE message SET state = ?2, accepted_at = 1, read_at = CASE WHEN ?2 = 'read' THEN 2 ELSE NULL END WHERE id = ?1",
        )
          .bind(first.messageId, state)
          .run();
      }
      const result = await prepareVersion(await depsOf(a.id), {
        previousId: first.messageId,
        brief: plainBrief(`ok-${state}-bis`),
      });
      expect(result.ok, state).toBe(true);
      if (!result.ok) {
        continue;
      }
      expect(result.prepared.recipient.userId).toBe(b.id);
      expect(result.prepared.recipient.email).toBe(b.email);
      expect(result.prepared.version).toMatchObject({
        previousId: first.messageId,
        rootId: first.messageId,
        versionNo: 2,
        threadId: first.messageId,
      });
      expect(result.prepared.replyTo).toBeNull();
      expect(result.prepared.existing).toBeNull();
    }
  });

  it("refuses with one uniform answer, and writes nothing, for every ineligible previous message", async () => {
    const { a, b } = await briefPair("v6-ineligible");
    const c = await briefPair("v6-ineligible-c");
    const before = await messageCount();
    const versionsBefore = await countRows(
      "message",
      "version_no IS NOT NULL",
      [],
    );
    const refusals: Record<string, unknown> = {};
    const ask = async (name: string, who: string, previousId: string) => {
      refusals[name] = await prepareVersion(await depsOf(who), {
        previousId,
        brief: plainBrief(`x-${name}`),
      });
    };

    // someone else's message, and a message the caller received
    const mine = await committedBrief(a, b, { brief: plainBrief("inel-1") });
    await ask("received", b.id, mine.messageId);
    await ask("stranger", c.a.id, mine.messageId);
    await ask("unknown id", a.id, "msg_ZZZZZZZZZZZZZZZZZZZZZZ");
    await ask("malformed id", a.id, "not-an-id");

    // a reply (canon_v 2 with a link), a skill (canon_v 3), a read-once brief
    const replyParent = await committedBrief(a, b, {
      brief: plainBrief("inel-reply"),
    });
    await env.DB.prepare(
      "UPDATE message SET state = 'accepted', accepted_at = 1 WHERE id = ?1",
    )
      .bind(replyParent.messageId)
      .run();
    const asReply = await committedBrief(a, b, {
      brief: plainBrief("inel-as-reply"),
    });
    await env.DB.prepare(
      "UPDATE message SET canon_v = 2, reply_to_id = ?2, thread_id = ?2 WHERE id = ?1",
    )
      .bind(asReply.messageId, replyParent.messageId)
      .run();
    await ask("reply", a.id, asReply.messageId);
    const asSkill = await committedBrief(a, b, {
      brief: plainBrief("inel-as-skill"),
    });
    await env.DB.prepare("UPDATE message SET canon_v = 3 WHERE id = ?1")
      .bind(asSkill.messageId)
      .run();
    await ask("skill", a.id, asSkill.messageId);
    const once = await committedBrief(a, b, {
      brief: plainBrief("inel-once"),
      options: { readOnce: true },
    });
    await ask("read once", a.id, once.messageId);

    // closed or lost: refused, recalled, expired, purged
    const closed: Record<string, string> = {
      refused:
        "UPDATE message SET state = 'refused', refused_at = 1 WHERE id = ?1",
      recalled:
        "UPDATE message SET state = 'recalled', recalled_at = 1 WHERE id = ?1",
      expired: "UPDATE message SET expires_at = 1 WHERE id = ?1",
      purged:
        "UPDATE message SET ciphertext = NULL, purged_at = 1 WHERE id = ?1",
    };
    for (const [name, sql] of Object.entries(closed)) {
      const row = await committedBrief(a, b, {
        brief: plainBrief(`inel-${name}`),
      });
      await env.DB.prepare(sql).bind(row.messageId).run();
      await ask(name, a.id, row.messageId);
    }

    // the pair ended on either side
    const removed = await briefPair("v6-ended-sender");
    const removedRow = await committedBrief(removed.a, removed.b, {
      brief: plainBrief("inel-removed"),
    });
    await env.DB.prepare(
      "UPDATE contact SET status = 'removed' WHERE owner_id = ?1 AND contact_user_id = ?2",
    )
      .bind(removed.a.id, removed.b.id)
      .run();
    await ask("sender removed the contact", removed.a.id, removedRow.messageId);
    const blocked = await briefPair("v6-ended-recipient");
    const blockedRow = await committedBrief(blocked.a, blocked.b, {
      brief: plainBrief("inel-blocked"),
    });
    await env.DB.prepare(
      "UPDATE contact SET status = 'blocked' WHERE owner_id = ?1 AND contact_user_id = ?2",
    )
      .bind(blocked.b.id, blocked.a.id)
      .run();
    await ask(
      "recipient blocked the sender",
      blocked.a.id,
      blockedRow.messageId,
    );

    for (const [name, result] of Object.entries(refusals)) {
      expect(result, name).toEqual({
        ok: false,
        reason: "version_unavailable",
      });
    }
    // Refusals write nothing beyond the messages the cases created themselves.
    const created = (await messageCount()) - before;
    expect(created).toBeGreaterThan(0);
    expect(await countRows("message", "version_no IS NOT NULL", [])).toBe(
      versionsBefore,
    );
  });

  it("refuses an earlier version while a newer one is open, and lets the newest be replaced", async () => {
    const { a, b } = await briefPair("v6-latest");
    const first = await committedBrief(a, b, { brief: plainBrief("latest-1") });
    const second = await committedVersion(
      a,
      first.messageId,
      plainBrief("latest-2"),
    );
    const early = await prepareVersion(await depsOf(a.id), {
      previousId: first.messageId,
      brief: plainBrief("latest-3"),
    });
    expect(early).toEqual({ ok: false, reason: "version_unavailable" });
    const late = await prepareVersion(await depsOf(a.id), {
      previousId: second.messageId,
      brief: plainBrief("latest-3"),
    });
    expect(late.ok && late.prepared.version?.versionNo).toBe(3);
    // The newer one recalled: the earlier one is the latest open version again, and the next
    // number is not the number of the recalled one.
    await env.DB.prepare(
      "UPDATE message SET state = 'recalled', recalled_at = 1 WHERE id = ?1",
    )
      .bind(second.messageId)
      .run();
    const again = await prepareVersion(await depsOf(a.id), {
      previousId: first.messageId,
      brief: plainBrief("latest-3"),
    });
    expect(again.ok && again.prepared.version?.versionNo).toBe(3);
  });

  it("refuses identical text, an invalid brief, an invalid option and a template that is not followed", async () => {
    const { a, b } = await briefPair("v6-rules");
    const first = await committedBrief(a, b, { brief: plainBrief("rules") });
    const deps = await depsOf(a.id);
    expect(
      await prepareVersion(deps, {
        previousId: first.messageId,
        brief: plainBrief("rules"),
      }),
    ).toEqual({ ok: false, reason: "version_identical" });
    const invalid = await prepareVersion(deps, {
      previousId: first.messageId,
      brief: { ...plainBrief("rules"), title: "" },
    });
    expect(invalid).toMatchObject({ ok: false, reason: "invalid" });
    const badActions = await prepareVersion(deps, {
      previousId: first.messageId,
      brief: plainBrief("rules-2"),
      actions: [""],
    });
    expect(badActions).toMatchObject({
      ok: false,
      reason: "invalid_option",
      refusal: { rule: "actions", actionRule: "empty", item: 1 },
    });
    const badTemplate = await prepareVersion(deps, {
      previousId: first.messageId,
      brief: plainBrief("rules-2"),
      template: "passation",
    });
    expect(badTemplate).toMatchObject({
      ok: false,
      reason: "invalid_option",
      refusal: { rule: "template" },
    });
  });

  it("allows 20 versions in a chain and refuses the 21st", async () => {
    const { a, b } = await briefPair("v6-many");
    const first = await committedBrief(a, b, { brief: plainBrief("many-1") });
    const second = await committedVersion(
      a,
      first.messageId,
      plainBrief("many-2"),
    );
    // Test-only shortcut: the stored number of the newest version is moved up the chain.
    await env.DB.prepare("UPDATE message SET version_no = ?2 WHERE id = ?1")
      .bind(second.messageId, LIMITS.versionsPerChain - 1)
      .run();
    const twentieth = await prepareVersion(await depsOf(a.id), {
      previousId: second.messageId,
      brief: plainBrief("many-20"),
    });
    expect(twentieth.ok && twentieth.prepared.version?.versionNo).toBe(
      LIMITS.versionsPerChain,
    );
    await env.DB.prepare("UPDATE message SET version_no = ?2 WHERE id = ?1")
      .bind(second.messageId, LIMITS.versionsPerChain)
      .run();
    expect(
      await prepareVersion(await depsOf(a.id), {
        previousId: second.messageId,
        brief: plainBrief("many-21"),
      }),
    ).toEqual({ ok: false, reason: "too_many_versions" });
  });
});

describe("commit", () => {
  it("writes version 2 to the same person in the same thread, with one ledger row and the arrival notification", async () => {
    const { a, b } = await briefPair("v6-commit");
    const root = await committedBrief(a, b, { brief: plainBrief("commit-1") });
    const second = await committedVersion(
      a,
      root.messageId,
      plainBrief("commit-2"),
    );
    expect(await versionRow(second.messageId)).toEqual({
      version_of: root.messageId,
      version_no: 2,
      thread_id: root.messageId,
      reply_to_id: null,
      superseded_at: null,
      canon_v: 1,
      recipient_id: b.id,
    });
    expect(
      await countRows("credit_ledger", "ref_id = ?1", [second.messageId]),
    ).toBe(1);
    expect(
      await countRows("message_key", "message_id = ?1", [second.messageId]),
    ).toBe(1);
    expect(
      await countRows(
        "notification",
        "ref_id = ?1 AND kind = 'message_received'",
        [second.messageId],
      ),
    ).toBe(1);
    // The root is untouched.
    expect(await versionRow(root.messageId)).toMatchObject({
      version_of: null,
      version_no: null,
      thread_id: null,
    });
    const opened = await readAccepted(env.DB, await ringOf(), second.messageId);
    expect(opened.ok && opened.recomputedSha256).toBe(second.sha256);
  });

  it("numbers version 3 from version 2 in the same chain and lists the whole thread", async () => {
    const { a, b } = await briefPair("v6-three");
    const root = await committedBrief(a, b, { brief: plainBrief("three-1") });
    const second = await committedVersion(
      a,
      root.messageId,
      plainBrief("three-2"),
    );
    const third = await committedVersion(
      a,
      second.messageId,
      plainBrief("three-3"),
    );
    expect(await versionRow(third.messageId)).toMatchObject({
      version_of: root.messageId,
      version_no: 3,
      thread_id: root.messageId,
      reply_to_id: null,
    });
    const items = await threadFor(env.DB, third.messageId, a.id, Date.now());
    expect(items.map((item) => item.id)).toEqual([
      root.messageId,
      second.messageId,
      third.messageId,
    ]);
    // The recipient sees the same thread.
    const theirs = await threadFor(env.DB, root.messageId, b.id, Date.now());
    expect(theirs).toHaveLength(3);
  });

  it("makes the version of a brief with actions a brief with actions (canon_v 4)", async () => {
    const { a, b } = await briefPair("v6-actions");
    const root = await committedBrief(a, b, {
      ...withActions(plainBrief("act-1"), ["Appeler le client"]),
    });
    const second = await committedVersion(
      a,
      root.messageId,
      plainBrief("act-2"),
      {
        actions: ["Appeler le client", "Envoyer le devis"],
      },
    );
    expect(await versionRow(second.messageId)).toMatchObject({ canon_v: 4 });
    expect(
      await env.DB.prepare("SELECT action_count FROM message WHERE id = ?1")
        .bind(second.messageId)
        .first<{ action_count: number }>(),
    ).toEqual({ action_count: 2 });
    const plain = await committedVersion(
      a,
      second.messageId,
      plainBrief("act-3"),
    );
    expect(await versionRow(plain.messageId)).toMatchObject({ canon_v: 1 });
  });

  it("answers a repeat with the stored receipt, not with an unavailable previous", async () => {
    const { a, b } = await briefPair("v6-replay");
    const root = await committedBrief(a, b, { brief: plainBrief("replay-1") });
    const second = await committedVersion(
      a,
      root.messageId,
      plainBrief("replay-2"),
    );
    const again = await prepareVersion(await depsOf(a.id), {
      previousId: root.messageId,
      brief: plainBrief("replay-2"),
    });
    expect(again.ok).toBe(true);
    if (!again.ok) {
      return;
    }
    expect(again.prepared.messageId).toBe(second.messageId);
    expect(again.prepared.existing?.messageId).toBe(second.messageId);
    expect(again.prepared.version?.versionNo).toBe(2);
    expect(await messageCount()).toBeGreaterThanOrEqual(2);
    const stored = await countRows("message", "version_of = ?1", [
      root.messageId,
    ]);
    expect(stored).toBe(1);
  });

  it("turns a revert to an earlier text into a new version, never a duplicate (W2)", async () => {
    const { a, b } = await briefPair("v6-revert");
    const root = await committedBrief(a, b, { brief: plainBrief("revert-A") });
    const second = await committedVersion(
      a,
      root.messageId,
      plainBrief("revert-B"),
    );
    const back = await prepareVersion(await depsOf(a.id), {
      previousId: second.messageId,
      brief: plainBrief("revert-A"),
    });
    expect(back.ok).toBe(true);
    if (!back.ok) {
      return;
    }
    expect(back.prepared.existing).toBeNull();
    expect(back.prepared.messageId).not.toBe(root.messageId);
    expect(back.prepared.version?.versionNo).toBe(3);
    const sent = await commitSend(await depsOf(a.id), back.prepared);
    expect(sent.ok && sent.status).toBe("sent");
    expect(await versionRow(back.prepared.messageId)).toMatchObject({
      version_of: root.messageId,
      version_no: 3,
    });
  });

  it("leaves nothing when the previous version is recalled between the prepare and the commit", async () => {
    const { a, b } = await briefPair("v6-race");
    const root = await committedBrief(a, b, { brief: plainBrief("race-1") });
    const second = await committedVersion(
      a,
      root.messageId,
      plainBrief("race-2"),
    );
    const deps = await depsOf(a.id);
    const prepared = await prepareVersion(deps, {
      previousId: second.messageId,
      brief: plainBrief("race-3"),
    });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }
    await env.DB.prepare(
      "UPDATE message SET state = 'recalled', recalled_at = 1 WHERE id = ?1",
    )
      .bind(second.messageId)
      .run();
    const before = await messageCount();
    const sent = await commitSend(deps, prepared.prepared);
    expect(sent).toEqual({ ok: false, reason: "version_unavailable" });
    expect(await messageCount()).toBe(before);
    expect(
      await countRows("credit_ledger", "ref_id = ?1", [
        prepared.prepared.messageId,
      ]),
    ).toBe(0);
    expect(
      await countRows("message_key", "message_id = ?1", [
        prepared.prepared.messageId,
      ]),
    ).toBe(0);
  });

  it("leaves nothing when a newer version of the same chain was committed first", async () => {
    const { a, b } = await briefPair("v6-twins");
    const root = await committedBrief(a, b, { brief: plainBrief("twins-1") });
    const deps = await depsOf(a.id);
    const first = await prepareVersion(deps, {
      previousId: root.messageId,
      brief: plainBrief("twins-2"),
    });
    const second = await prepareVersion(deps, {
      previousId: root.messageId,
      brief: plainBrief("twins-3"),
    });
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) {
      return;
    }
    expect((await commitSend(deps, first.prepared)).ok).toBe(true);
    expect(await commitSend(deps, second.prepared)).toEqual({
      ok: false,
      reason: "version_unavailable",
    });
  });
});

describe("hold", () => {
  it("writes supersedes_id and gives the view of the version, with the number and the date of the previous one", async () => {
    const { a, b } = await briefPair("v6-hold");
    const root = await committedBrief(a, b, { brief: plainBrief("hold-1") });
    const deps = await depsOf(a.id);
    const prepared = await prepareVersion(deps, {
      previousId: root.messageId,
      brief: plainBrief("hold-2"),
    });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }
    const held = await holdSend(
      env.DB,
      deps.ring,
      prepared.prepared,
      null,
      Date.now(),
    );
    expect(held.kind).toBe("held");
    if (held.kind !== "held") {
      return;
    }
    const row = await env.DB.prepare(
      "SELECT supersedes_id, canon_v, reply_to_id FROM pending_send WHERE id = ?1",
    )
      .bind(held.pendingId)
      .first();
    expect(row).toEqual({
      supersedes_id: root.messageId,
      canon_v: 1,
      reply_to_id: null,
    });
    const view = await getPendingView(
      env.DB,
      deps.ring,
      held.pendingId,
      a.id,
      Date.now(),
    );
    expect(view.kind).toBe("pending");
    if (view.kind !== "pending") {
      return;
    }
    expect(view.version).toEqual({
      previousId: root.messageId,
      versionNo: 2,
      previousCreatedAt: expect.any(Number),
    });
    expect(view.reply).toBeNull();
    // A held brief has no version.
    const plain = await holdSend(
      env.DB,
      deps.ring,
      (await prepareVersionOrThrow(deps, root.messageId, "hold-plain"))
        .withoutVersion,
      null,
      Date.now(),
    );
    expect(plain.kind).toBe("held");
    if (plain.kind !== "held") {
      return;
    }
    const plainView = await getPendingView(
      env.DB,
      deps.ring,
      plain.pendingId,
      a.id,
      Date.now(),
    );
    expect(plainView.kind === "pending" && plainView.version).toBeNull();
  });

  it("never merges a held version with a held plain brief of the same text", async () => {
    const { a, b } = await briefPair("v6-hold-twin");
    const root = await committedBrief(a, b, { brief: plainBrief("twin-1") });
    const deps = await depsOf(a.id);
    const version = await prepareVersionOrThrow(deps, root.messageId, "twin-2");
    const heldVersion = await holdSend(
      env.DB,
      deps.ring,
      version.prepared,
      null,
      Date.now(),
    );
    expect(heldVersion.kind).toBe("held");
    const heldPlain = await holdSend(
      env.DB,
      deps.ring,
      version.withoutVersion,
      null,
      Date.now(),
    );
    expect(heldPlain).toEqual({ kind: "refused", code: "options_differ" });
  });
});

// The prepared version of `previousId` and the same prepared send without its version link.
async function prepareVersionOrThrow(
  deps: Awaited<ReturnType<typeof depsOf>>,
  previousId: string,
  tag: string,
) {
  const result = await prepareVersion(deps, {
    previousId,
    brief: plainBrief(tag),
  });
  if (!result.ok) {
    throw new Error(`prepareVersion refused: ${result.reason}`);
  }
  return {
    prepared: result.prepared,
    withoutVersion: { ...result.prepared, version: null },
  };
}
