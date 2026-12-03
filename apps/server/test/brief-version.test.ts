// Versions of a brief, sender side (plan 10-06, BRIEF-01, decisions F1, G7-G10, G19): prepareVersion
// (eligibility, one uniform refusal), the commit with the version link re-checked inside the INSERT,
// the hold, then send_brief_version and the /confirmer variant.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { readAccepted } from "../src/core/messages.ts";
import { getPendingView, holdSend } from "../src/core/policy/egress.ts";
import { LIMITS } from "../src/core/policy/limits.ts";
import { commitSend } from "../src/core/send-message.ts";
import { recallMessage } from "../src/core/sent.ts";
import { threadFor } from "../src/core/thread.ts";
import { prepareVersion } from "../src/core/version.ts";
import { relayEgressHoldPolicies } from "../src/mcp/register.ts";
import { buildMcpServer } from "../src/mcp/server.ts";
import {
  PENDING_FIRST_LINE,
  SKILL_HOLD_REASON_LINE,
} from "../src/read/model-text.ts";
import { assertServerAuthoredAnswer } from "./helpers/compromised-model.ts";
import { mcpRpc } from "./helpers/oauth-flow.ts";
import { callTool, countRows, sampleBrief } from "./helpers/phase3.ts";
import { acceptedMessage, openMessage, pendingRows } from "./helpers/phase4.ts";
import { ringOf } from "./helpers/phase8.ts";
import { installedSkillPair } from "./helpers/phase9.ts";
import {
  briefPair,
  committedBrief,
  committedVersion,
  plainBrief,
  versionRow,
  withActions,
} from "./helpers/phase10.ts";
import { decode, h1Of, page, post } from "./helpers/signin.ts";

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

const BASE = env.PUBLIC_BASE_URL.replace(/\/+$/, "");

type Pair = Awaited<ReturnType<typeof briefPair>>;

// A brief that a's Claude sent through the real tool, and its id.
async function sentBrief(
  pair: Pair,
  tag: string,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const sent = await callTool(pair.a.token, "send_message", {
    to: pair.b.email,
    ...sampleBrief(tag),
    ...extra,
  });
  if (sent.isError) {
    throw new Error(`send_message refused: ${sent.text}`);
  }
  return String(sent.structured?.messageId);
}

function versionCall(
  token: string,
  previousId: string,
  tag: string,
  extra: Record<string, unknown> = {},
) {
  return callTool(token, "send_brief_version", {
    message_id: previousId,
    ...sampleBrief(tag),
    ...extra,
  });
}

// a read a message of b (the read window opens): the next send of a is held for the web.
async function readerOf(pair: Pair): Promise<void> {
  const received = await acceptedMessage(pair.b, pair.a, sampleBrief("lue"));
  const read = await openMessage(pair.a.token, received.id);
  if (read.isError) {
    throw new Error(`open_message refused: ${read.text}`);
  }
}

describe("from Claude", () => {
  it("sends version 2 untainted, with the receipt sentence, the number and the id it replaces, then a repeat is a duplicate", async () => {
    const pair = await briefPair("v6-tool");
    const first = await sentBrief(pair, "tool-1");
    const sent = await versionCall(pair.a.token, first, "tool-2");
    expect(sent.isError).toBe(false);
    expect(sent.structured?.status).toBe("sent");
    expect(sent.structured?.versionNo).toBe(2);
    expect(sent.structured?.replaces).toBe(first);
    expect(sent.structured?.recipient.email).toBe(pair.b.email);
    const id = String(sent.structured?.messageId);
    expect(id).not.toBe(first);
    expect(sent.text).toMatch(
      new RegExp(
        `^Version 2 envoyée à ${pair.b.email} — identifiant ${id}, \\d+ caractères, empreinte SHA-256 [0-9a-f]{64}\\. Elle remplace la version envoyée le \\d{4}-\\d{2}-\\d{2}\\. Envois effectués : 2\\.$`,
      ),
    );
    assertServerAuthoredAnswer(sent.text, { base: BASE });
    expect(sent.text).not.toContain("tool-2");
    expect(await versionRow(id)).toMatchObject({
      version_of: first,
      version_no: 2,
      thread_id: first,
      reply_to_id: null,
      recipient_id: pair.b.id,
    });
    expect(await countRows("credit_ledger", "ref_id = ?1", [id])).toBe(1);

    const again = await versionCall(pair.a.token, first, "tool-2");
    expect(again.isError).toBe(false);
    expect(again.structured?.status).toBe("duplicate");
    expect(again.structured?.messageId).toBe(id);
    expect(again.structured?.versionNo).toBe(2);
    expect(again.text.startsWith("Version 2 déjà envoyée à ")).toBe(true);
    assertServerAuthoredAnswer(again.text, { base: BASE });
    expect(await countRows("credit_ledger", "ref_id = ?1", [id])).toBe(1);
  });

  it("refuses with the sentences of the UI-SPEC, writes nothing and never echoes the text", async () => {
    const pair = await briefPair("v6-refuse");
    const stranger = await briefPair("v6-refuse-stranger");
    const first = await sentBrief(pair, "ref-1");
    const second = await versionCall(pair.a.token, first, "ref-2");
    const secondId = String(second.structured?.messageId);
    const before = await countRows("message", "version_no IS NOT NULL", []);

    // The earlier version while a newer one is open, someone else's message, an unknown id.
    for (const [name, call] of [
      ["earlier", await versionCall(pair.a.token, first, "ref-3")],
      ["someone else", await versionCall(stranger.a.token, secondId, "ref-3")],
      [
        "unknown",
        await versionCall(pair.a.token, "msg_ZZZZZZZZZZZZZZZZZZZZZZ", "ref-3"),
      ],
      ["received", await versionCall(pair.b.token, secondId, "ref-3")],
    ] as const) {
      expect(call.isError, name).toBe(true);
      // The first block: a call of the recipient also carries the count line of the reminder.
      expect(call.blocks[0], name).toBe(
        "Version refusée : ce brief ne peut plus recevoir de nouvelle version. Rien n'a été envoyé.",
      );
      expect(call.structured, name).toBeUndefined();
    }
    const identical = await versionCall(pair.a.token, secondId, "ref-2");
    expect(identical.isError).toBe(true);
    expect(identical.text).toBe(
      "Version refusée : le texte est identique à la version précédente. Rien n'a été envoyé.",
    );
    const invalid = await callTool(pair.a.token, "send_brief_version", {
      message_id: secondId,
      ...sampleBrief("ref-4"),
      title: "",
    });
    expect(invalid.isError).toBe(true);
    expect(invalid.text).toContain("Brief refusé : le champ");
    const badTemplate = await versionCall(pair.a.token, secondId, "ref-5", {
      template: "passation",
    });
    expect(badTemplate.isError).toBe(true);
    expect(badTemplate.text).toContain("le modèle Passation de dossier attend");
    expect(await countRows("message", "version_no IS NOT NULL", [])).toBe(
      before,
    );
    for (const call of [identical, invalid, badTemplate]) {
      assertServerAuthoredAnswer(call.text, { base: BASE });
      expect(call.text).not.toContain("ref-");
    }
    // The 21st version of a chain.
    await env.DB.prepare("UPDATE message SET version_no = ?2 WHERE id = ?1")
      .bind(secondId, LIMITS.versionsPerChain)
      .run();
    const many = await versionCall(pair.a.token, secondId, "ref-many");
    expect(many.isError).toBe(true);
    expect(many.text).toBe(
      `Version refusée : ce brief a déjà ${LIMITS.versionsPerChain} versions. Rien n'a été envoyé.`,
    );
  });

  it("refuses a version of a read-once brief", async () => {
    const pair = await briefPair("v6-once");
    const once = await sentBrief(pair, "once-1", { read_once: true });
    const call = await versionCall(pair.a.token, once, "once-2");
    expect(call.isError).toBe(true);
    expect(call.text).toContain("ne peut plus recevoir de nouvelle version");
    // The tool has no way to ask for read once on a version.
    const asked = await versionCall(pair.a.token, once, "once-3", {
      read_once: true,
    });
    expect(asked.isError).toBe(true);
  });

  it("holds the version after a read and gives the confirmation URL; nothing leaves", async () => {
    const pair = await briefPair("v6-held");
    const first = await sentBrief(pair, "held-1");
    await readerOf(pair);
    const held = await versionCall(pair.a.token, first, "held-2");
    expect(held.isError).toBe(false);
    expect(held.structured?.status).toBe("pending");
    expect(held.structured?.versionNo).toBe(2);
    expect(held.structured?.replaces).toBe(first);
    expect(held.structured?.recipient.email).toBe(pair.b.email);
    const url = String(held.structured?.confirmationUrl);
    expect(url).toMatch(new RegExp(`^${BASE}/confirmer/[0-9a-f]{32}$`));
    const lines = held.text.split("\n");
    expect(lines[0]).toBe(PENDING_FIRST_LINE);
    expect(lines).toContain(
      `Pour que l'envoi parte, l'utilisateur doit ouvrir cette page et le confirmer : ${url}`,
    );
    expect(
      lines.some((line) =>
        /^Nouvelle version 2 d'un brief envoyé le \d{4}-\d{2}-\d{2}\.$/.test(
          line,
        ),
      ),
    ).toBe(true);
    assertServerAuthoredAnswer(held.text, { base: BASE });
    expect(held.text).not.toContain("held-2");
    expect(await countRows("message", "version_of = ?1", [first])).toBe(0);
    const pendings = await pendingRows(pair.a.id);
    expect(pendings).toHaveLength(1);
    const row = await env.DB.prepare(
      "SELECT supersedes_id FROM pending_send WHERE id = ?1",
    )
      .bind(url.split("/").pop())
      .first();
    expect(row).toEqual({ supersedes_id: first });
    // The same request again lands on the same held request.
    const twice = await versionCall(pair.a.token, first, "held-2");
    expect(twice.structured?.status).toBe("pending");
    expect(twice.structured?.confirmationUrl).toBe(url);
    expect(twice.text).toContain("Une demande identique est déjà en attente.");
  });

  it("holds the version under a skill taint too (I2), with the wording of the skill cause", async () => {
    const skill = await installedSkillPair("v6-skill-taint");
    // b installed a skill of a: b is held. b has sent a brief to a, and asks for a version of it.
    const sent = await callTool(skill.b.token, "send_message", {
      to: skill.a.email,
      ...sampleBrief("skill-1"),
    });
    // The very send is held too: the version is asked of a brief that left through the web.
    expect(sent.structured?.status).toBe("pending");
    const pendingId = String(sent.structured?.confirmationUrl).split("/").pop();
    const confirmed = await post(
      `/confirmer/${pendingId}/envoyer`,
      {},
      { cookie: skill.b.cookie },
    );
    expect(confirmed.status).toBe(303);
    const row = await env.DB.prepare(
      "SELECT message_id FROM pending_send WHERE id = ?1",
    )
      .bind(pendingId)
      .first<{ message_id: string }>();
    const held = await versionCall(
      skill.b.token,
      String(row?.message_id),
      "skill-2",
    );
    expect(held.isError).toBe(false);
    expect(held.structured?.status).toBe("pending");
    expect(held.text).toContain(SKILL_HOLD_REASON_LINE);
    expect(held.text).not.toContain("a été lu dans les dernières");
    expect(
      await countRows("message", "version_of = ?1", [String(row?.message_id)]),
    ).toBe(0);
  });
});

describe("on /confirmer", () => {
  // The brief of the page tests: three lines of context, one of them changes.
  const before = {
    context: "Ligne un conservée.\nLigne deux retirée.\nLigne trois conservée.",
  };
  const after = {
    context:
      "Ligne un conservée.\nLigne deux remplacée par celle-ci.\nLigne trois conservée.",
  };

  async function heldVersion(
    prefix: string,
    extra: Record<string, unknown> = {},
  ) {
    const pair = await briefPair(prefix);
    const first = await sentBrief(pair, `${prefix}-1`, before);
    await readerOf(pair);
    const held = await versionCall(pair.a.token, first, `${prefix}-2`, {
      ...after,
      ...extra,
    });
    if (held.structured?.status !== "pending") {
      throw new Error(`version not held: ${held.text}`);
    }
    const pendingId = String(held.structured?.confirmationUrl).split("/").pop();
    return { pair, first, pendingId: String(pendingId) };
  }

  it("shows the version variant: heading, lead with the number and the date, the diff with its signs, no copy button", async () => {
    const { pair, pendingId } = await heldVersion("v6-page");
    const shown = await page(`/confirmer/${pendingId}`, pair.a.cookie);
    expect(shown.response.status).toBe(200);
    expect(h1Of(shown.html)).toBe("Confirmer cette nouvelle version ?");
    expect(shown.text).toMatch(
      /Elle remplacera la version 1 envoyée le [^.]+ à /,
    );
    expect(shown.text).toContain(pair.b.email);
    expect(shown.text).toContain("Ce qui change");
    expect(shown.html).toContain("diff-add");
    expect(shown.html).toContain("diff-del");
    expect(shown.html).toContain("Ligne deux retirée.");
    expect(shown.html).toContain("Ligne deux remplacée par celle-ci.");
    // The sign of each changed line is in the markup, and its words are spoken.
    expect(shown.text).toMatch(/\+ .*Ligne deux remplacée par celle-ci\./);
    expect(shown.text).toMatch(/− .*Ligne deux retirée\./);
    expect(shown.text).toContain("(ajoutée)");
    expect(shown.text).toContain("(retirée)");
    expect(shown.text).toContain("Texte qui serait envoyé");
    expect(shown.text).toContain("Envoyer la nouvelle version");
    expect(shown.text).toContain("Annuler l'envoi");
    expect(shown.text).toContain(
      "le texte des versions précédentes est effacé de",
    );
    expect(shown.html).not.toContain("data-copy");
    expect(shown.text).not.toContain("Copier");
  });

  it("shows the option notices of the version and says when the previous text is gone", async () => {
    const { pair, first, pendingId } = await heldVersion("v6-page-opt", {
      actions: ["Appeler le client"],
    });
    const shown = await page(`/confirmer/${pendingId}`, pair.a.cookie);
    expect(shown.text).toContain("Actions à suivre");
    expect(shown.text).toContain("Appeler le client");
    await env.DB.prepare(
      "UPDATE message SET ciphertext = NULL, purged_at = 1 WHERE id = ?1",
    )
      .bind(first)
      .run();
    const gone = await page(`/confirmer/${pendingId}`, pair.a.cookie);
    expect(gone.text).toContain(
      "Le texte de la version précédente n'est plus disponible",
    );
    expect(gone.html).not.toContain("diff-add");
  });

  it("sends the version on confirmation, in the same thread, and redirects like a brief", async () => {
    const { pair, first, pendingId } = await heldVersion("v6-confirm");
    const confirmed = await post(
      `/confirmer/${pendingId}/envoyer`,
      {},
      { cookie: pair.a.cookie },
    );
    expect(confirmed.status).toBe(303);
    expect(confirmed.headers.get("location")).toBe(
      "/envois-en-attente?msg=envoye",
    );
    const row = await env.DB.prepare(
      "SELECT status, message_id FROM pending_send WHERE id = ?1",
    )
      .bind(pendingId)
      .first<{ status: string; message_id: string }>();
    expect(row?.status).toBe("confirmed");
    expect(await versionRow(String(row?.message_id))).toMatchObject({
      version_of: first,
      version_no: 2,
      thread_id: first,
      reply_to_id: null,
      recipient_id: pair.b.id,
    });
    expect(
      await countRows("credit_ledger", "ref_id = ?1", [
        String(row?.message_id),
      ]),
    ).toBe(1);
  });

  it("closes the request when the previous version was recalled in between: nothing is sent", async () => {
    const { pair, first, pendingId } = await heldVersion("v6-closed");
    expect(
      (await recallMessage(env.DB, first, pair.a.id, Date.now())).changed,
    ).toBe(true);
    const answer = await post(
      `/confirmer/${pendingId}/envoyer`,
      {},
      { cookie: pair.a.cookie },
    );
    expect(answer.status).toBe(409);
    const html = await answer.text();
    expect(h1Of(html)).toBe("Ce brief ne peut plus partir");
    expect(decode(html)).toContain("Rien n'est parti.");
    expect(await countRows("message", "version_of = ?1", [first])).toBe(0);
    const row = await env.DB.prepare(
      "SELECT status FROM pending_send WHERE id = ?1",
    )
      .bind(pendingId)
      .first<{ status: string }>();
    expect(row?.status).toBe("refused");
  });

  it("tags the held version « Version 2 » on /envois-en-attente", async () => {
    const { pair } = await heldVersion("v6-list");
    const list = await page("/envois-en-attente", pair.a.cookie);
    expect(list.response.status).toBe(200);
    expect(list.text).toContain("Version 2");
    expect(list.text).toContain(pair.b.email);
  });
});

describe("tools/list", () => {
  let owner: Pair["a"];
  beforeAll(async () => {
    owner = (await briefPair("v6-surface")).a;
  });

  it("lists send_brief_version with the annotations and the inputs of the UI-SPEC, and no recipient or read-once input", async () => {
    const listed = await mcpRpc(
      owner.token,
      { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
      { protocolVersion: "2025-06-18" },
    );
    const tools = (listed.body?.result?.tools ?? []) as {
      name: string;
      title?: string;
      annotations?: Record<string, unknown>;
      inputSchema?: {
        properties?: Record<string, unknown>;
        required?: string[];
      };
      outputSchema?: { properties?: Record<string, unknown> };
    }[];
    const entry = tools.find((tool) => tool.name === "send_brief_version");
    expect(entry?.title).toBe("Envoyer une nouvelle version d'un brief");
    expect(entry?.annotations).toEqual({
      title: "Envoyer une nouvelle version d'un brief",
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: true,
    });
    expect(Object.keys(entry?.inputSchema?.properties ?? {}).sort()).toEqual([
      "actions",
      "constraints",
      "context",
      "decisions",
      "idempotency_key",
      "message_id",
      "objective",
      "open_questions",
      "template",
      "title",
    ]);
    expect(entry?.inputSchema?.required).toEqual([
      "message_id",
      "title",
      "objective",
      "context",
      "decisions",
      "constraints",
      "open_questions",
    ]);
    expect(Object.keys(entry?.outputSchema?.properties ?? {})).toEqual(
      expect.arrayContaining(["versionNo", "replaces", "status"]),
    );
  });

  it("declares send_brief_version after-read in the hold-policy map", () => {
    const server = buildMcpServer({
      props: { userId: "u", authorizedAt: new Date().toISOString() },
      env,
      meta: { era: undefined, clientCaps: undefined },
      waitUntil: () => {},
      grantId: "AbCdEfGhIjKlMnOp",
    });
    expect(relayEgressHoldPolicies(server).get("send_brief_version")).toBe(
      "after-read",
    );
  });
});
