// Versions of a brief, recipient side (plan 10-07, BRIEF-01, roadmap criterion 1, decisions F2, F3,
// G10-G12): while a newer version of a chain is open the earlier one is never handed to Claude, never
// listed, never accepted; accepting a version erases the text of every earlier one in the same batch;
// a newer version that is refused, recalled or lapsed gives the earlier one back. The first describes
// cover the core and the tools (task 1), the last one the pages of both people (task 2).
import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import {
  decideMessage,
  listInbox,
  markTransmitted,
  readAccepted,
} from "../src/core/messages.ts";
import { claimReminder } from "../src/core/reminders.ts";
import { recallMessage } from "../src/core/sent.ts";
import { openMessageStep } from "../src/mcp/tools/open-message.ts";
import {
  NOT_FOUND_TEXT,
  supersededText,
  versionHeaderLine,
  versionInboxSentence,
} from "../src/read/model-text.ts";
import { keyringFromEnv } from "../src/vault/vault.ts";
import { assertServerAuthoredText } from "./helpers/compromised-model.ts";
import { type ClaudeAccount, callTool, sampleBrief } from "./helpers/phase3.ts";
import { acceptedMessage, openMessage, taintOf } from "./helpers/phase4.ts";
import { keyCount, messageRow } from "./helpers/phase5.ts";
import { briefPair, versionRow } from "./helpers/phase10.ts";
import { page, post } from "./helpers/signin.ts";

const BASE = env.PUBLIC_BASE_URL.replace(/\/+$/, "");

interface Pair {
  a: ClaudeAccount;
  b: ClaudeAccount;
}

// The brief of a, delivered to b and not decided.
async function sentBrief(pair: Pair, tag: string): Promise<string> {
  const sent = await callTool(pair.a.token, "send_message", {
    to: pair.b.email,
    ...sampleBrief(tag),
  });
  if (sent.isError) {
    throw new Error(`send_message refused: ${sent.text}`);
  }
  return String(sent.structured?.messageId);
}

// A new version of `previousId`, delivered to b and not decided.
async function sentVersion(
  pair: Pair,
  previousId: string,
  tag: string,
): Promise<string> {
  const sent = await callTool(pair.a.token, "send_brief_version", {
    message_id: previousId,
    ...sampleBrief(tag),
  });
  if (sent.isError) {
    throw new Error(`send_brief_version refused: ${sent.text}`);
  }
  return String(sent.structured?.messageId);
}

async function accept(b: ClaudeAccount, id: string): Promise<number> {
  const response = await post(
    `/messages/${id}/accepter`,
    {},
    { cookie: b.cookie },
  );
  return response.status;
}

async function refuse(b: ClaudeAccount, id: string): Promise<number> {
  const response = await post(
    `/messages/${id}/refuser`,
    {},
    { cookie: b.cookie },
  );
  return response.status;
}

function deps(b: ClaudeAccount, now = Date.now()) {
  return {
    db: env.DB,
    ring: () => keyringFromEnv(env),
    userId: b.id,
    now,
    base: BASE,
    productName: env.PRODUCT_NAME,
  };
}

function textOf(step: Awaited<ReturnType<typeof openMessageStep>>): string {
  return (step.result.content[0] as { text: string }).text;
}

async function row(id: string) {
  return env.DB.prepare(
    "SELECT state, ciphertext, accepted_at, superseded_at, purged_at, read_at FROM message WHERE id = ?1",
  )
    .bind(id)
    .first<{
      state: string;
      ciphertext: unknown;
      accepted_at: number | null;
      superseded_at: number | null;
      purged_at: number | null;
      read_at: number | null;
    }>();
}

describe("reads", () => {
  it("hands Claude only the latest version: the earlier one is superseded, not listed, not transmitted, no taint", async () => {
    const pair = await briefPair("v7-reads");
    const first = await acceptedMessage(
      pair.a,
      pair.b,
      sampleBrief("V7-READS-ONE"),
    );
    const second = await sentVersion(pair, first.id, "V7-READS-TWO");

    // The earlier version, accepted and never read: the answer names the newer one, and the call
    // records no read taint (it reads nothing).
    expect(await taintOf(pair.b.id)).toBeNull();
    const step = await openMessageStep(deps(pair.b), { id: first.id });
    expect(step.outcome).toBe("superseded");
    expect(step.result.isError).not.toBe(true);
    expect(textOf(step)).toBe(supersededText(BASE, second));
    expect(textOf(step)).toBe(
      `Une version plus récente de ce message existe : ${BASE}/messages/${second}`,
    );
    assertServerAuthoredText(textOf(step), { base: BASE });
    expect(textOf(step)).not.toContain("V7-READS-ONE");
    expect(await taintOf(pair.b.id)).toBeNull();
    expect((await row(first.id))?.read_at).toBeNull();

    // The gate of every read says no, and the list shows the latest version only.
    expect(await markTransmitted(env.DB, first.id, pair.b.id, Date.now())).toBe(
      false,
    );
    const listed = await callTool(pair.b.token, "list_inbox", {});
    expect(listed.text).toContain(second);
    expect(listed.text).not.toContain(first.id);
    expect(listed.text).toContain(
      versionInboxSentence(2, (await messageRow(first.id))?.created_at ?? 0),
    );
    assertServerAuthoredText(
      versionInboxSentence(2, (await messageRow(first.id))?.created_at ?? 0),
      { base: BASE },
    );
  });

  it("a version delivered but not decided is not readable either, and says so only by the not accepted text", async () => {
    const pair = await briefPair("v7-reads-delivered");
    const first = await sentBrief(pair, "V7-RD-ONE");
    const second = await sentVersion(pair, first, "V7-RD-TWO");
    // The earlier one is only delivered: nothing of it is handed over, whatever the newer one is.
    const step = await openMessageStep(deps(pair.b), { id: first });
    expect(textOf(step)).not.toContain("V7-RD-ONE");
    expect(step.result.isError).not.toBe(true);
    // The newer one is delivered, not accepted: the generic not accepted answer.
    const newer = await openMessage(pair.b.token, second);
    expect(newer.text).not.toContain("V7-RD-TWO");
  });
});

describe("accept", () => {
  it("accepting the newer version erases the earlier text and its keys in the same batch, and Claude reads the newer one with its version line", async () => {
    const pair = await briefPair("v7-accept");
    const first = await acceptedMessage(
      pair.a,
      pair.b,
      sampleBrief("V7-ACCEPT-ONE"),
    );
    const second = await sentVersion(pair, first.id, "V7-ACCEPT-TWO");
    expect((await messageRow(first.id))?.ciphertext).not.toBeNull();
    expect(await keyCount(first.id)).toBeGreaterThan(0);

    expect(await accept(pair.b, second)).toBe(303);

    // The earlier version: text, keys and the readable copy are gone, the erasure is dated.
    const erased = await row(first.id);
    expect(erased?.ciphertext).toBeNull();
    expect(erased?.purged_at).not.toBeNull();
    expect(erased?.superseded_at).not.toBeNull();
    expect(erased?.superseded_at).toBe((await row(second))?.accepted_at);
    expect(await keyCount(first.id)).toBe(0);
    expect((await versionRow(first.id))?.superseded_at).not.toBeNull();
    const opened = await readAccepted(
      env.DB,
      await keyringFromEnv(env),
      first.id,
    );
    expect(opened.ok).toBe(false);

    // The newer one is accepted and still has its text.
    const accepted = await row(second);
    expect(accepted?.state).toBe("accepted");
    expect(accepted?.ciphertext).not.toBeNull();
    expect(accepted?.superseded_at).toBeNull();
    expect(await keyCount(second)).toBeGreaterThan(0);

    // Claude reads the newer version, with the header line naming the version and the day.
    const read = await openMessage(pair.b.token, second);
    expect(read.isError).toBe(false);
    const created = (await messageRow(first.id))?.created_at ?? 0;
    expect(read.text).toContain(versionHeaderLine(2, created));
    assertServerAuthoredText(versionHeaderLine(2, created), { base: BASE });
    expect(read.text).toContain("V7-ACCEPT-TWO");
    expect(read.text).not.toContain("V7-ACCEPT-ONE");
    expect(read.text.indexOf(versionHeaderLine(2, created))).toBeLessThan(
      read.text.indexOf("<<<"),
    );

    // The earlier version answers « superseded », and accepting it again changes nothing.
    const step = await openMessageStep(deps(pair.b), { id: first.id });
    expect(step.outcome).toBe("superseded");
    expect(textOf(step)).toBe(supersededText(BASE, second));
    expect(await accept(pair.b, first.id)).toBe(303);
    expect((await row(first.id))?.ciphertext).toBeNull();
    expect((await row(first.id))?.superseded_at).toBe(erased?.superseded_at);
    expect(
      await decideMessage(env.DB, first.id, pair.b.id, "accepted", Date.now()),
    ).toMatchObject({ changed: false });
  });

  it("a chain of three: accepting version 3 erases version 1 and version 2 together, and version 2 cannot be accepted while version 3 is open", async () => {
    const pair = await briefPair("v7-chain");
    const first = await acceptedMessage(
      pair.a,
      pair.b,
      sampleBrief("V7-CHAIN-ONE"),
    );
    const second = await sentVersion(pair, first.id, "V7-CHAIN-TWO");
    const third = await sentVersion(pair, second, "V7-CHAIN-THREE");

    // Version 2 is delivered but superseded: the accept changes nothing.
    expect(await accept(pair.b, second)).toBe(303);
    expect((await row(second))?.state).toBe("delivered");
    expect((await row(second))?.ciphertext).not.toBeNull();
    expect((await row(first.id))?.ciphertext).not.toBeNull();

    expect(await accept(pair.b, third)).toBe(303);
    for (const id of [first.id, second]) {
      const erased = await row(id);
      expect(erased?.ciphertext, id).toBeNull();
      expect(erased?.superseded_at, id).not.toBeNull();
      expect(await keyCount(id), id).toBe(0);
    }
    expect((await row(third))?.state).toBe("accepted");
    expect((await row(third))?.ciphertext).not.toBeNull();
  });

  it("a plain brief keeps its single decision: accepting it erases nothing of any other message", async () => {
    const pair = await briefPair("v7-plain");
    const other = await acceptedMessage(
      pair.a,
      pair.b,
      sampleBrief("V7-PLAIN-OTHER"),
    );
    const plain = await sentBrief(pair, "V7-PLAIN-TWO");
    expect(await accept(pair.b, plain)).toBe(303);
    expect((await row(plain))?.state).toBe("accepted");
    expect((await row(other.id))?.ciphertext).not.toBeNull();
    expect((await row(other.id))?.superseded_at).toBeNull();
  });
});

describe("fallback", () => {
  it("a newer version that is refused gives the earlier one back: it can be accepted, then read", async () => {
    const pair = await briefPair("v7-refuse");
    const first = await sentBrief(pair, "V7-REFUSE-ONE");
    const second = await sentVersion(pair, first, "V7-REFUSE-TWO");

    // While version 2 is open, version 1 cannot be accepted.
    expect(await accept(pair.b, first)).toBe(303);
    expect((await row(first))?.state).toBe("delivered");

    expect(await refuse(pair.b, second)).toBe(303);
    expect((await row(second))?.state).toBe("refused");
    expect(await accept(pair.b, first)).toBe(303);
    expect((await row(first))?.state).toBe("accepted");
    expect((await row(first))?.superseded_at).toBeNull();
    const read = await openMessage(pair.b.token, first);
    expect(read.isError).toBe(false);
    expect(read.text).toContain("V7-REFUSE-ONE");
  });

  it("a newer version recalled before acceptance gives the earlier one back to Claude", async () => {
    const pair = await briefPair("v7-recall");
    const first = await acceptedMessage(
      pair.a,
      pair.b,
      sampleBrief("V7-RECALL-ONE"),
    );
    const second = await sentVersion(pair, first.id, "V7-RECALL-TWO");
    expect(
      (await openMessageStep(deps(pair.b), { id: first.id })).outcome,
    ).toBe("superseded");

    expect(
      (await recallMessage(env.DB, second, pair.a.id, Date.now())).outcome,
    ).toBe("recalled");
    const read = await openMessage(pair.b.token, first.id);
    expect(read.isError).toBe(false);
    expect(read.text).toContain("V7-RECALL-ONE");
  });

  it("a newer version that lapsed gives the earlier one back", async () => {
    const pair = await briefPair("v7-lapse");
    const first = await acceptedMessage(
      pair.a,
      pair.b,
      sampleBrief("V7-LAPSE-ONE"),
    );
    const second = await sentVersion(pair, first.id, "V7-LAPSE-TWO");
    // Version 2 was created after version 1; its validity ends first when it is made shorter.
    await env.DB.prepare("UPDATE message SET expires_at = ?2 WHERE id = ?1")
      .bind(second, Date.now() + 1000)
      .run();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.now() + 5000);
      const step = await openMessageStep(deps(pair.b, Date.now()), {
        id: first.id,
      });
      expect(step.outcome).toBe("ok");
      expect(textOf(step)).toContain("V7-LAPSE-ONE");
    } finally {
      vi.useRealTimers();
    }
  });

  it("a newer version accepted then recalled leaves the earlier text gone: the erasure is at acceptance", async () => {
    const pair = await briefPair("v7-gone");
    const first = await acceptedMessage(
      pair.a,
      pair.b,
      sampleBrief("V7-GONE-ONE"),
    );
    const second = await sentVersion(pair, first.id, "V7-GONE-TWO");
    expect(await accept(pair.b, second)).toBe(303);
    expect(
      (await recallMessage(env.DB, second, pair.a.id, Date.now())).outcome,
    ).toBe("recalled");

    expect((await row(first.id))?.ciphertext).toBeNull();
    expect(await keyCount(first.id)).toBe(0);
    const step = await openMessageStep(deps(pair.b), { id: first.id });
    expect(textOf(step)).not.toContain("V7-GONE-ONE");
    expect(step.outcome).not.toBe("ok");
    const second_ = await openMessageStep(deps(pair.b), { id: second });
    expect(second_.outcome).toBe("not_found");
    expect(textOf(second_)).toBe(NOT_FOUND_TEXT);
  });

  it("the sender cannot recall an earlier version whose text was erased by an acceptance", async () => {
    const pair = await briefPair("v7-norecall");
    const first = await acceptedMessage(
      pair.a,
      pair.b,
      sampleBrief("V7-NR-ONE"),
    );
    const second = await sentVersion(pair, first.id, "V7-NR-TWO");
    expect(await accept(pair.b, second)).toBe(303);
    const recalled = await recallMessage(
      env.DB,
      first.id,
      pair.a.id,
      Date.now(),
    );
    expect(recalled.changed).toBe(false);
    expect((await row(first.id))?.state).toBe("accepted");
  });
});

describe("count", () => {
  it("counts only the latest delivered version as awaiting a decision, and lists the earlier one among the treated, tagged as replaced", async () => {
    const pair = await briefPair("v7-count");
    const first = await sentBrief(pair, "V7-COUNT-ONE");
    expect((await claimReminder(env.DB, pair.b.id, Date.now())).total).toBe(1);
    const second = await sentVersion(pair, first, "V7-COUNT-TWO");

    const inbox = await listInbox(env.DB, pair.b.id, Date.now());
    expect(inbox.pendingCount).toBe(1);
    expect(inbox.pending.map((entry) => entry.id)).toEqual([second]);
    expect(inbox.doneCount).toBe(1);
    expect(inbox.done[0]?.id).toBe(first);
    expect(inbox.done[0]?.tag).toBe("superseded");
    expect(inbox.pending[0]?.versionNo).toBe(2);

    // The reminder counts the latest version only.
    const claim = await claimReminder(env.DB, pair.b.id, Date.now());
    expect(claim.total).toBe(1);

    // The web list says so with the tag « Remplacée » and the version tag.
    const list = await page("/messages", pair.b.cookie);
    expect(list.text).toContain("À décider (1)");
    expect(list.text).toContain("Déjà traités (1)");
    expect(list.text).toContain("Remplacée");
    expect(list.text).toContain("Version 2");
  });

  it("an earlier version erased by an acceptance is listed as replaced, never as unavailable", async () => {
    const pair = await briefPair("v7-count-erased");
    const first = await acceptedMessage(
      pair.a,
      pair.b,
      sampleBrief("V7-CE-ONE"),
    );
    const second = await sentVersion(pair, first.id, "V7-CE-TWO");
    expect(await accept(pair.b, second)).toBe(303);
    const inbox = await listInbox(env.DB, pair.b.id, Date.now());
    const tags = Object.fromEntries(
      [...inbox.pending, ...inbox.done].map((entry) => [entry.id, entry.tag]),
    );
    expect(tags[first.id]).toBe("superseded");
    expect(tags[second]).toBe("accepted");
  });
});
