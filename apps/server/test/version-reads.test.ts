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
  supersededText,
  versionHeaderLine,
  versionInboxSentence,
} from "../src/read/model-text.ts";
import { fmtDay } from "../src/ui/page.tsx";
import { keyringFromEnv } from "../src/vault/vault.ts";
import { assertServerAuthoredText } from "./helpers/compromised-model.ts";
import { type ClaudeAccount, callTool, sampleBrief } from "./helpers/phase3.ts";
import { acceptedMessage, openMessage, taintOf } from "./helpers/phase4.ts";
import { keyCount, messageRow } from "./helpers/phase5.ts";
import { briefPair, versionRow } from "./helpers/phase10.ts";
import { h1Of, page, post } from "./helpers/signin.ts";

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

  // Quick fix 2026-12-03 (finding 1): the acceptance of a version is its point of no return. The
  // earlier text is gone at acceptance, so the accepted version can no longer be recalled: the
  // recipient always keeps the one text the acceptance left them.
  it("a newer version, once accepted, can no longer be recalled: the erasure is at acceptance and the accepted text stays", async () => {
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
    ).toBe("too_late");

    expect((await row(first.id))?.ciphertext).toBeNull();
    expect(await keyCount(first.id)).toBe(0);
    const step = await openMessageStep(deps(pair.b), { id: first.id });
    expect(textOf(step)).not.toContain("V7-GONE-ONE");
    expect(step.outcome).not.toBe("ok");
    const second_ = await openMessageStep(deps(pair.b), { id: second });
    expect(second_.outcome).toBe("ok");
    expect(textOf(second_)).toContain("V7-GONE-TWO");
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

// The pages of both people (plan 10-07 task 2, UI-SPEC D152, D155 to D157, D165).
async function createdAt(id: string): Promise<number> {
  return (await messageRow(id))?.created_at ?? 0;
}

describe("pages: the recipient's decision page of a version", () => {
  it("shows the line diff of the previous text against the new one, the lead, the Alert, and refuses before it accepts", async () => {
    const pair = await briefPair("v7-pg-decision");
    const first = await acceptedMessage(
      pair.a,
      pair.b,
      sampleBrief("V7-PG-ONE"),
    );
    const second = await sentVersion(pair, first.id, "V7-PG-TWO");
    const view = await page(`/messages/${second}`, pair.b.cookie);
    expect(view.response.status).toBe(200);
    expect(h1Of(view.html)).toBe("Nouvelle version d'un brief");
    expect(view.text).toContain(
      `${pair.a.email} a envoyé la version 2 d'un brief que vous avez reçu le ${fmtDay(await createdAt(first.id))}.`,
    );
    expect(view.text).toContain("Ce qui change");
    // The diff: the old line is removed, the new one added, both escaped; the page carries no
    // other text of the brief.
    expect(view.html).toContain("diff-del");
    expect(view.html).toContain("diff-add");
    expect(view.text).toContain("V7-PG-ONE");
    expect(view.text).toContain("V7-PG-TWO");
    expect(view.text).toContain(
      `Si vous acceptez cette version, le texte des versions précédentes est effacé de ${env.PRODUCT_NAME} et votre Claude ne lira plus que celle-ci.`,
    );
    const refuseAt = view.html.indexOf("Refuser cette version");
    const acceptAt = view.html.indexOf("Accepter cette version");
    expect(refuseAt).toBeGreaterThan(0);
    expect(acceptAt).toBeGreaterThan(refuseAt);
    expect(view.html).toContain(`/messages/${second}/accepter`);
    expect(view.html).toContain(`/messages/${second}/refuser`);
  });

  it("says the previous text is gone, instead of the diff, when the previous version is no longer open", async () => {
    const pair = await briefPair("v7-pg-gone");
    const first = await sentBrief(pair, "V7-PG-GONE-ONE");
    const second = await sentVersion(pair, first, "V7-PG-GONE-TWO");
    // The previous version's validity ends first (it is made shorter, then time passes).
    await env.DB.prepare("UPDATE message SET expires_at = ?2 WHERE id = ?1")
      .bind(first, Date.now() + 1000)
      .run();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.now() + 5000);
      const view = await page(`/messages/${second}`, pair.b.cookie);
      expect(h1Of(view.html)).toBe("Nouvelle version d'un brief");
      expect(view.text).toContain(
        "La version précédente n'est plus disponible : vous lirez le texte complet après acceptation.",
      );
      expect(view.html).not.toContain("diff-del");
      expect(view.text).not.toContain("V7-PG-GONE-ONE");
      expect(view.text).not.toContain("V7-PG-GONE-TWO");
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens the previous text only for a message of the same sender to the same recipient (T-10-33)", async () => {
    const pair = await briefPair("v7-pg-cross");
    const other = await briefPair("v7-pg-cross-other");
    // Someone else's brief, to a third person: never the base of a diff.
    const foreign = await sentBrief(other, "V7-PG-FOREIGN");
    const first = await sentBrief(pair, "V7-PG-CROSS-ONE");
    const second = await sentVersion(pair, first, "V7-PG-CROSS-TWO");
    await env.DB.prepare("UPDATE message SET version_of = ?2 WHERE id = ?1")
      .bind(second, foreign)
      .run();
    const view = await page(`/messages/${second}`, pair.b.cookie);
    expect(view.text).not.toContain("V7-PG-FOREIGN");
    expect(view.text).not.toContain("V7-PG-CROSS-ONE");
    expect(view.html).not.toContain("diff-del");
  });

  it("is the same 404 page for the sender, a stranger and an unknown id (no oracle)", async () => {
    const pair = await briefPair("v7-pg-oracle");
    const stranger = await briefPair("v7-pg-oracle-s");
    const first = await sentBrief(pair, "V7-PG-O-ONE");
    const second = await sentVersion(pair, first, "V7-PG-O-TWO");
    const own = await page(`/messages/${second}`, pair.a.cookie);
    const foreign = await page(`/messages/${second}`, stranger.b.cookie);
    expect(own.response.status).toBe(404);
    expect(foreign.response.status).toBe(404);
    expect(foreign.text).not.toContain("V7-PG-O-TWO");
  });
});

describe("pages: superseded states of the recipient", () => {
  it("an earlier version not erased but superseded: the info Alert and the link to the newer one; a delivered one has no accept form", async () => {
    const pair = await briefPair("v7-pg-super");
    const first = await sentBrief(pair, "V7-PG-S-ONE");
    const second = await sentVersion(pair, first, "V7-PG-S-TWO");
    const decision = await page(`/messages/${first}`, pair.b.cookie);
    expect(decision.response.status).toBe(200);
    expect(decision.text).toContain(
      "Une version plus récente de ce brief existe.",
    );
    expect(decision.html).toContain(`href="/messages/${second}"`);
    expect(decision.text).toContain("Voir la version 2");
    expect(decision.html).not.toContain(`/messages/${first}/accepter`);
    expect(decision.html).toContain(`/messages/${first}/refuser`);

    const accepted = await briefPair("v7-pg-super-acc");
    const one = await acceptedMessage(
      accepted.a,
      accepted.b,
      sampleBrief("V7-PG-SA-ONE"),
    );
    const two = await sentVersion(accepted, one.id, "V7-PG-SA-TWO");
    const reading = await page(`/messages/${one.id}`, accepted.b.cookie);
    expect(reading.response.status).toBe(200);
    expect(reading.text).toContain(
      "Une version plus récente de ce brief existe.",
    );
    expect(reading.html).toContain(`href="/messages/${two}"`);
    // The text is still there (only an acceptance erases it).
    expect(reading.text).toContain("V7-PG-SA-ONE");
  });

  it("an erased earlier version: the « Version remplacée » page, the day, the number, the link and no text", async () => {
    const pair = await briefPair("v7-pg-erased");
    const first = await acceptedMessage(
      pair.a,
      pair.b,
      sampleBrief("V7-PG-E-ONE"),
    );
    const second = await sentVersion(pair, first.id, "V7-PG-E-TWO");
    expect(await accept(pair.b, second)).toBe(303);
    const erasedAt = (await row(first.id))?.superseded_at ?? 0;
    const view = await page(`/messages/${first.id}`, pair.b.cookie);
    expect(view.response.status).toBe(200);
    expect(h1Of(view.html)).toBe("Version remplacée");
    expect(view.text).toContain(
      `Le texte de cette version a été effacé de ${env.PRODUCT_NAME} le ${fmtDay(erasedAt)}, quand vous avez accepté la version 2.`,
    );
    expect(view.html).toContain(`href="/messages/${second}"`);
    expect(view.html).not.toContain("V7-PG-E-ONE");
    expect(view.html).not.toContain("/original.md");
    const file = await page(`/messages/${first.id}/original.md`, pair.b.cookie);
    expect(file.text).not.toContain("V7-PG-E-ONE");
  });

  it("the reading page of an accepted version carries the version fact, the erasure sentence and the thread", async () => {
    const pair = await briefPair("v7-pg-reading");
    const first = await acceptedMessage(
      pair.a,
      pair.b,
      sampleBrief("V7-PG-R-ONE"),
    );
    const second = await sentVersion(pair, first.id, "V7-PG-R-TWO");
    expect(await accept(pair.b, second)).toBe(303);
    const view = await page(`/messages/${second}`, pair.b.cookie);
    expect(view.response.status).toBe(200);
    expect(view.text).toContain("Version");
    expect(view.text).toContain(
      `2 (remplace la version du ${fmtDay(await createdAt(first.id))})`,
    );
    expect(view.text).toContain(
      `La version précédente a été effacée de ${env.PRODUCT_NAME} quand vous avez accepté celle-ci.`,
    );
    expect(view.text).toContain("V7-PG-R-TWO");
    expect(view.text).not.toContain("V7-PG-R-ONE");
    // The thread lists the earlier version and this one.
    expect(view.html).toContain(`/messages/${first.id}`);
    expect(view.text).toContain("(ce message)");
  });
});

describe("pages: the sender's side", () => {
  it("/envois rows carry « Version 2 » and « Remplacée »; /envois/<id> shows the version facts and the erasure, never the erased text", async () => {
    const pair = await briefPair("v7-pg-sender");
    const first = await acceptedMessage(
      pair.a,
      pair.b,
      sampleBrief("V7-PG-X-ONE"),
    );
    const second = await sentVersion(pair, first.id, "V7-PG-X-TWO");

    const before = await page(`/envois/${second}`, pair.a.cookie);
    expect(before.response.status).toBe(200);
    expect(before.text).toContain("Version précédente");
    expect(before.html).toContain(`href="/envois/${first.id}"`);
    expect(before.text).toContain("V7-PG-X-TWO");
    // The earlier one is still shown with its text until the recipient accepts the newer one.
    expect((await page(`/envois/${first.id}`, pair.a.cookie)).text).toContain(
      "V7-PG-X-ONE",
    );

    expect(await accept(pair.b, second)).toBe(303);
    const erasedAt = (await row(first.id))?.superseded_at ?? 0;
    const list = await page("/envois", pair.a.cookie);
    expect(list.text).toContain("Version 2");
    expect(list.text).toContain("Remplacée");

    const detail = await page(`/envois/${first.id}`, pair.a.cookie);
    expect(detail.response.status).toBe(200);
    expect(detail.text).toContain(
      `Texte effacé le ${fmtDay(erasedAt)} : votre contact a accepté la version 2.`,
    );
    expect(detail.text).not.toContain("V7-PG-X-ONE");
    expect(detail.html).not.toContain("/rappeler");
    const newer = await page(`/envois/${second}`, pair.a.cookie);
    expect(newer.text).toContain("V7-PG-X-TWO");
  });

  it("list_sent says « Version 2. » and « Remplacée par une version acceptée. » in fixed sentences", async () => {
    const pair = await briefPair("v7-pg-listsent");
    const first = await acceptedMessage(
      pair.a,
      pair.b,
      sampleBrief("V7-PG-L-ONE"),
    );
    const second = await sentVersion(pair, first.id, "V7-PG-L-TWO");
    expect(await accept(pair.b, second)).toBe(303);
    const listed = await callTool(pair.a.token, "list_sent", {});
    const lineOf = (id: string) =>
      listed.text.split("\n").find((line) => line.includes(id)) ?? "";
    expect(lineOf(second)).toContain(" Version 2.");
    expect(lineOf(second)).not.toContain("Remplacée");
    expect(lineOf(first.id)).toContain(" Remplacée par une version acceptée.");
    expect(lineOf(first.id)).not.toContain("Version 2");
    assertServerAuthoredText(lineOf(second), { base: BASE });
    expect(listed.text).not.toContain("V7-PG-L");
  });
});
