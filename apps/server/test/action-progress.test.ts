// Actions and consent (plan 10-10, BRIEF-03, roadmap criterion 3): the sender attaches actions, the
// recipient ticks them on the web and chooses there whether the sender may see the progress, and the
// sender sees it only while the recipient agrees. Progress and consent are web-only writes; no MCP
// tool reaches them. The first describe is the recipient's side (task 1), the second the sender's
// (task 2).
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  markProgress,
  maskToPositions,
  positionsToMask,
  progressForRecipient,
  progressForSender,
  setConsent,
} from "../src/core/action-progress.ts";
import { purgeClosedMessages } from "../src/core/retention.ts";
import { recallMessage } from "../src/core/sent.ts";
import { listToolsInProcess } from "./helpers/in-process.ts";
import { captureConsole } from "./helpers/oauth-flow.ts";
import { type ClaudeAccount, callTool, sampleBrief } from "./helpers/phase3.ts";
import { acceptedMessage, readerPair } from "./helpers/phase4.ts";
import { page, post } from "./helpers/signin.ts";

const ACTIONS = [
  "Appeler le client",
  "Envoyer le devis",
  "Relire <b>le contrat</b>",
];

let counter = 0;

// A fresh pair (the 10 sends per hour cap is per sender) and a brief with actions, accepted on the
// web by the reader.
async function acceptedWithActions(
  prefix: string,
  actions: readonly string[] = ACTIONS,
): Promise<{ a: ClaudeAccount; b: ClaudeAccount; id: string }> {
  counter += 1;
  const { a, b } = await readerPair(`${prefix}-${counter}`);
  const sent = await callTool(a.token, "send_message", {
    to: b.email,
    ...sampleBrief(`CANARY-ACT-${counter}`),
    actions,
  });
  if (sent.isError) {
    throw new Error(`send_message refused: ${sent.text}`);
  }
  const id = String(sent.structured?.messageId);
  const accepted = await post(
    `/messages/${id}/accepter`,
    {},
    { cookie: b.cookie },
  );
  if (accepted.status !== 303) {
    throw new Error(`accept answered ${accepted.status}`);
  }
  return { a, b, id };
}

interface ProgressColumns {
  actions_done: number;
  progress_shared_at: number | null;
  progress_updated_at: number | null;
  action_count: number;
}

async function columns(id: string): Promise<ProgressColumns> {
  const row = await env.DB.prepare(
    "SELECT actions_done, progress_shared_at, progress_updated_at, action_count FROM message WHERE id = ?1",
  )
    .bind(id)
    .first<ProgressColumns>();
  if (!row) {
    throw new Error("no such message");
  }
  return row;
}

function inputTag(html: string, name: string): string {
  const match = new RegExp(`<input[^>]*name="${name}"[^>]*>`).exec(html);
  return match?.[0] ?? "";
}

describe("recipient", () => {
  it("shows the checklist and the consent block, ticks, unticks, shares and stops sharing", async () => {
    const { a, b, id } = await acceptedWithActions("rec-flow");
    const path = `/messages/${id}`;
    const first = await page(path, b.cookie);
    expect(first.response.status).toBe(200);
    expect(first.text).toContain("Actions à suivre");
    expect(first.html).toContain('id="actions"');
    expect(first.html).toContain(`action="${path}/actions"`);
    expect(first.html).toContain(`action="${path}/avancement"`);
    for (const position of [1, 2, 3]) {
      const tag = inputTag(first.html, `action-${position}`);
      expect(tag).toContain('type="checkbox"');
      expect(tag).not.toMatch(/\bchecked\b/);
    }
    expect(first.text).toContain("1. ");
    expect(first.text).toContain("Appeler le client");
    expect(first.text).toContain(`Partager l'avancement avec ${a.email} ?`);
    expect(first.text).toContain("Partager l'avancement");
    // An action written by the sender is text, never markup.
    expect(first.html).not.toContain("<b>le contrat");
    expect(first.html).toContain("&lt;b&gt;le contrat");

    const ticked = await post(
      `${path}/actions`,
      { "action-1": "1", "action-3": "1" },
      { cookie: b.cookie },
    );
    expect(ticked.status).toBe(303);
    expect(ticked.headers.get("location")).toBe(
      `${path}?msg=avancement-enregistre#actions`,
    );
    const afterTick = await columns(id);
    expect(afterTick.actions_done).toBe(5);
    expect(afterTick.progress_updated_at).not.toBeNull();
    expect(afterTick.progress_shared_at).toBeNull();
    const second = await page(`${path}?msg=avancement-enregistre`, b.cookie);
    expect(second.text).toContain("Avancement enregistré.");
    expect(inputTag(second.html, "action-1")).toMatch(/\bchecked\b/);
    expect(inputTag(second.html, "action-2")).not.toMatch(/\bchecked\b/);
    expect(inputTag(second.html, "action-3")).toMatch(/\bchecked\b/);

    const cleared = await post(`${path}/actions`, {}, { cookie: b.cookie });
    expect(cleared.status).toBe(303);
    expect((await columns(id)).actions_done).toBe(0);
    const third = await page(path, b.cookie);
    expect(inputTag(third.html, "action-1")).not.toMatch(/\bchecked\b/);

    const shared = await post(
      `${path}/avancement`,
      { partager: "1" },
      { cookie: b.cookie },
    );
    expect(shared.status).toBe(303);
    expect(shared.headers.get("location")).toBe(
      `${path}?msg=avancement-partage#actions`,
    );
    expect((await columns(id)).progress_shared_at).not.toBeNull();
    const fourth = await page(`${path}?msg=avancement-partage`, b.cookie);
    expect(fourth.text).toContain("Avancement partagé.");
    expect(fourth.text).toContain(
      `Avancement partagé avec ${a.email} depuis le`,
    );
    expect(fourth.text).toContain("Ne plus partager");
    expect(fourth.text).not.toContain("ne voit rien de ce que vous cochez");

    const stopped = await post(
      `${path}/avancement`,
      { partager: "0" },
      { cookie: b.cookie },
    );
    expect(stopped.status).toBe(303);
    expect(stopped.headers.get("location")).toBe(
      `${path}?msg=avancement-arrete#actions`,
    );
    expect((await columns(id)).progress_shared_at).toBeNull();
    const fifth = await page(`${path}?msg=avancement-arrete`, b.cookie);
    expect(fifth.text).toContain("Vous ne partagez plus l'avancement.");
    expect(fifth.text).toContain(
      `${a.email} ne voit rien de ce que vous cochez`,
    );
  });

  it("bounds the ticks to the actions of the brief and ignores what is not a position", async () => {
    const { b, id } = await acceptedWithActions("rec-bound");
    const path = `/messages/${id}`;
    const response = await post(
      `${path}/actions`,
      { "action-1": "1", "action-4": "1", "action-0": "1", "action-x": "1" },
      { cookie: b.cookie },
    );
    expect(response.status).toBe(303);
    expect((await columns(id)).actions_done).toBe(1);
    expect(positionsToMask([1, 4, 0, -1, 2.5, 11, 10])).toBe(1 + 8 + 512);
    expect(maskToPositions(0b1011, 3)).toEqual([1, 2]);
  });

  it("refuses a cross-origin POST on both routes and changes nothing", async () => {
    const { b, id } = await acceptedWithActions("rec-origin");
    const path = `/messages/${id}`;
    for (const [route, fields] of [
      ["actions", { "action-1": "1" }],
      ["avancement", { partager: "1" }],
    ] as const) {
      const cross = await post(`${path}/${route}`, fields, {
        cookie: b.cookie,
        headers: { Origin: "https://evil.example" },
        withOrigin: false,
      });
      expect(cross.status).toBe(403);
    }
    const row = await columns(id);
    expect(row.actions_done).toBe(0);
    expect(row.progress_shared_at).toBeNull();
  });

  it("answers the 404 page to the sender, a stranger and an unknown id, and changes nothing", async () => {
    const { a, id } = await acceptedWithActions("rec-stranger");
    const { b: stranger } = await readerPair("rec-stranger-x");
    const path = `/messages/${id}`;
    for (const cookie of [a.cookie, stranger.cookie]) {
      const ticked = await post(
        `${path}/actions`,
        { "action-1": "1" },
        { cookie },
      );
      expect(ticked.status).toBe(404);
      const shared = await post(
        `${path}/avancement`,
        { partager: "1" },
        { cookie },
      );
      expect(shared.status).toBe(404);
    }
    const unknown = await post(
      "/messages/msg_AAAAAAAAAAAAAAAAAAAAAA/actions",
      { "action-1": "1" },
      { cookie: stranger.cookie },
    );
    expect(unknown.status).toBe(404);
    const malformed = await post(
      "/messages/not-an-id/avancement",
      { partager: "1" },
      { cookie: stranger.cookie },
    );
    expect(malformed.status).toBe(404);
    const row = await columns(id);
    expect(row.actions_done).toBe(0);
    expect(row.progress_shared_at).toBeNull();
  });

  it("answers the 404 page for a delivered message and for a plain brief", async () => {
    counter += 1;
    const { a, b } = await readerPair(`rec-state-${counter}`);
    const sent = await callTool(a.token, "send_message", {
      to: b.email,
      ...sampleBrief("CANARY-ACT-DELIVERED"),
      actions: ACTIONS,
    });
    const deliveredId = String(sent.structured?.messageId);
    const early = await post(
      `/messages/${deliveredId}/actions`,
      { "action-1": "1" },
      { cookie: b.cookie },
    );
    expect(early.status).toBe(404);
    const earlyShare = await post(
      `/messages/${deliveredId}/avancement`,
      { partager: "1" },
      { cookie: b.cookie },
    );
    expect(earlyShare.status).toBe(404);
    expect((await columns(deliveredId)).actions_done).toBe(0);

    const plain = await acceptedMessage(a, b);
    const onPlain = await post(
      `/messages/${plain.id}/actions`,
      { "action-1": "1" },
      { cookie: b.cookie },
    );
    expect(onPlain.status).toBe(404);
    const plainPage = await page(`/messages/${plain.id}`, b.cookie);
    expect(plainPage.html).not.toContain('id="actions"');
    expect(plainPage.html).not.toContain("/avancement");
  });

  it("has no checklist and no consent block on a brief without actions", async () => {
    counter += 1;
    const { a, b } = await readerPair(`rec-plain-${counter}`);
    const plain = await acceptedMessage(a, b);
    const { text, html } = await page(`/messages/${plain.id}`, b.cookie);
    expect(html).not.toContain(`/messages/${plain.id}/actions`);
    expect(text).not.toContain("Partager l'avancement");
  });

  it("writes through the core only with the recipient, an open state and within the actions", async () => {
    const { a, b, id } = await acceptedWithActions("rec-core");
    const now = Date.now();
    expect(await markProgress(env.DB, id, a.id, [1], now)).toBe(false);
    expect(await setConsent(env.DB, id, a.id, true, now)).toBe(false);
    expect(await markProgress(env.DB, id, b.id, [2, 3], now)).toBe(true);
    expect((await columns(id)).actions_done).toBe(6);
    const view = await progressForRecipient(env.DB, id, b.id);
    expect(view).toMatchObject({ total: 3, done: [2, 3], sharedAt: null });
    expect(await progressForRecipient(env.DB, id, a.id)).toBeNull();
    // The same ticks again do not move the time of the last change.
    const before = (await columns(id)).progress_updated_at;
    expect(await markProgress(env.DB, id, b.id, [2, 3], now + 5000)).toBe(true);
    expect((await columns(id)).progress_updated_at).toBe(before);
    // Past the validity nothing is written.
    const later = Date.now() + 31 * 24 * 3600 * 1000;
    expect(await markProgress(env.DB, id, b.id, [1], later)).toBe(false);
    expect(await setConsent(env.DB, id, b.id, true, later)).toBe(false);
    expect(await progressForSender(env.DB, id, a.id, Date.now())).toBeNull();
  });

  it("logs closed outcomes only, never an action text or an id", async () => {
    const { b, id } = await acceptedWithActions("rec-log");
    const capture = captureConsole();
    try {
      await post(
        `/messages/${id}/actions`,
        { "action-2": "1" },
        { cookie: b.cookie },
      );
      await post(
        `/messages/${id}/avancement`,
        { partager: "1" },
        { cookie: b.cookie },
      );
      await post(
        `/messages/${id}/avancement`,
        { partager: "0" },
        { cookie: b.cookie },
      );
    } finally {
      capture.restore();
    }
    const events = capture.lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((entry) => entry.event === "action_progress");
    expect(events.map((entry) => entry.progressOutcome)).toEqual([
      "marked",
      "shared",
      "unshared",
    ]);
    expect(capture.text()).not.toContain("Envoyer le devis");
    expect(capture.text()).not.toContain(id);
  });
});

// A message of a pair whose recipient ticked the given positions, and shared or not.
async function ticked(
  prefix: string,
  positions: readonly number[],
  share: boolean,
): Promise<{ a: ClaudeAccount; b: ClaudeAccount; id: string }> {
  const made = await acceptedWithActions(prefix);
  const fields: Record<string, string> = {};
  for (const position of positions) {
    fields[`action-${position}`] = "1";
  }
  const response = await post(`/messages/${made.id}/actions`, fields, {
    cookie: made.b.cookie,
  });
  if (response.status !== 303) {
    throw new Error(`ticks answered ${response.status}`);
  }
  if (share) {
    const consent = await post(
      `/messages/${made.id}/avancement`,
      { partager: "1" },
      { cookie: made.b.cookie },
    );
    if (consent.status !== 303) {
      throw new Error(`consent answered ${consent.status}`);
    }
  }
  return made;
}

const NO_CONSENT = (email: string) =>
  `${email} n'a pas choisi de partager l'avancement.`;

function sentLine(text: string, id: string): string {
  return text.split("\n").find((line) => line.includes(id)) ?? "";
}

describe("sender", () => {
  it("shows one sentence and nothing else before the consent, even after ticks", async () => {
    const { a, b, id } = await ticked("snd-before", [1, 3], false);
    const detail = await page(`/envois/${id}`, a.cookie);
    expect(detail.response.status).toBe(200);
    expect(detail.text).toContain("Actions à suivre");
    expect(detail.text).toContain(NO_CONSENT(b.email));
    expect(detail.text).not.toMatch(/\d+ sur \d+/);
    expect(detail.text).not.toContain("faites");
    expect(detail.text).not.toContain("mise à jour");
    expect(detail.text).not.toContain(": faite");
    const section = /id="actions".*?<\/section>/s.exec(detail.html)?.[0] ?? "";
    expect(section).toContain("n&#39;a pas choisi");
    expect(section).not.toContain("<time");
    expect(section).not.toContain("<ol");
    const listed = await callTool(a.token, "list_sent", {});
    expect(sentLine(listed.text, id)).not.toContain("Avancement");
    expect(listed.text).not.toContain("actions faites");
    expect(await progressForSender(env.DB, id, a.id, Date.now())).toBeNull();
  });

  it("shows the count, the date and each action with the consent, then hides it again when withdrawn", async () => {
    const { a, b, id } = await ticked("snd-after", [1, 3], true);
    const detail = await page(`/envois/${id}`, a.cookie);
    expect(detail.text).toMatch(
      /2 sur 3 faites \(mise à jour le .+ à \d{2}:\d{2}\)/,
    );
    expect(detail.text).not.toContain(NO_CONSENT(b.email));
    expect(detail.text).toContain("1. Appeler le client : faite");
    expect(detail.text).toContain("2. Envoyer le devis : à faire");
    expect(detail.text).toContain("3. Relire <b>le contrat</b> : faite");
    expect(detail.html).not.toContain("<b>le contrat");
    const listed = await callTool(a.token, "list_sent", {});
    expect(sentLine(listed.text, id)).toContain(
      "Avancement partagé : 2 sur 3 actions faites.",
    );
    expect(listed.isError).toBe(false);
    expect(await progressForSender(env.DB, id, a.id, Date.now())).toMatchObject(
      {
        total: 3,
        done: [1, 3],
      },
    );
    // Nobody but the sender of the message reads it.
    expect(await progressForSender(env.DB, id, b.id, Date.now())).toBeNull();

    const stopped = await post(
      `/messages/${id}/avancement`,
      { partager: "0" },
      { cookie: b.cookie },
    );
    expect(stopped.status).toBe(303);
    const hidden = await page(`/envois/${id}`, a.cookie);
    expect(hidden.text).toContain(NO_CONSENT(b.email));
    expect(hidden.text).not.toMatch(/\d+ sur \d+/);
    expect(hidden.text).not.toContain("mise à jour");
    const listedAgain = await callTool(a.token, "list_sent", {});
    expect(sentLine(listedAgain.text, id)).not.toContain("Avancement");
  });

  it("says 0 sur n and no date when the recipient shares before ticking anything", async () => {
    const { a, id } = await ticked("snd-zero", [], true);
    const detail = await page(`/envois/${id}`, a.cookie);
    expect(detail.text).toContain("0 sur 3 faites");
    expect(detail.text).not.toContain("mise à jour");
    expect(detail.text).toContain("1. Appeler le client : à faire");
  });

  // Quick fix 2026-12-03 (finding 2): a closed brief shows its sender nothing of the progress. A
  // recall clears the consent and the ticks in its batch; an expiry hides them at read time and the
  // hourly purge clears them.
  it("shows nothing of the progress once the brief is recalled or expired", async () => {
    const recalledPair = await ticked("snd-recall", [2], true);
    const recalled = await recallMessage(
      env.DB,
      recalledPair.id,
      recalledPair.a.id,
      Date.now(),
    );
    expect(recalled.changed).toBe(true);
    const afterRecall = await page(
      `/envois/${recalledPair.id}`,
      recalledPair.a.cookie,
    );
    expect(afterRecall.text).toContain(
      "Ce brief est fermé : son avancement n'est plus affiché.",
    );
    expect(afterRecall.text).not.toContain("sur 3 faites");
    expect(afterRecall.text).not.toContain("Action 2 : faite");
    expect(afterRecall.text).not.toContain("Envoyer le devis");
    expect(afterRecall.text).not.toContain("Appeler le client");
    // The recipient can no longer change it.
    expect(
      await markProgress(
        env.DB,
        recalledPair.id,
        recalledPair.b.id,
        [1],
        Date.now(),
      ),
    ).toBe(false);

    const expiredPair = await ticked("snd-expiry", [1, 2, 3], true);
    const later = Date.now() + 31 * 24 * 3600 * 1000;
    // The hourly run at a time past the validity: the row is aligned to « expired » and cleared.
    await purgeClosedMessages(env.DB, later);
    const afterExpiry = await page(
      `/envois/${expiredPair.id}`,
      expiredPair.a.cookie,
    );
    expect(afterExpiry.text).toContain(
      "Ce brief est fermé : son avancement n'est plus affiché.",
    );
    expect(afterExpiry.text).not.toContain("sur 3 faites");
    expect(afterExpiry.text).not.toContain("Relire");
    const listed = await callTool(expiredPair.a.token, "list_sent", {});
    expect(sentLine(listed.text, expiredPair.id)).not.toContain(
      "Avancement partagé",
    );
    expect((await columns(expiredPair.id)).progress_shared_at).toBeNull();
    expect((await columns(expiredPair.id)).actions_done).toBe(0);
  });

  it("goes with the account of the recipient", async () => {
    const { b, id } = await ticked("snd-cascade", [1], true);
    await env.DB.prepare('DELETE FROM "user" WHERE "id" = ?1').bind(b.id).run();
    const row = await env.DB.prepare("SELECT id FROM message WHERE id = ?1")
      .bind(id)
      .first();
    expect(row).toBeNull();
  });

  it("adds nothing to a brief without actions", async () => {
    counter += 1;
    const { a, b } = await readerPair(`snd-plain-${counter}`);
    const plain = await acceptedMessage(a, b);
    const detail = await page(`/envois/${plain.id}`, a.cookie);
    expect(detail.html).not.toContain('id="actions"');
    expect(detail.text).not.toContain("avancement");
    const listed = await callTool(a.token, "list_sent", {});
    expect(listed.text).not.toContain("Avancement");
  });

  it("gives no tool a way to tick an action or to give consent", async () => {
    counter += 1;
    const { a } = await readerPair(`snd-tools-${counter}`);
    const tools = (await listToolsInProcess(env, a.id)) as {
      name: string;
      inputSchema?: { properties?: Record<string, unknown> };
    }[];
    expect(tools.length).toBeGreaterThan(0);
    const FORBIDDEN =
      /avancement|progress|consent|cocher|tick|done|fait|partager|share_progress/i;
    for (const tool of tools) {
      expect(tool.name, tool.name).not.toMatch(FORBIDDEN);
      for (const property of Object.keys(tool.inputSchema?.properties ?? {})) {
        expect(property, `${tool.name}.${property}`).not.toMatch(FORBIDDEN);
      }
    }
  });
});
