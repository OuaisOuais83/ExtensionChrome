// The consent to share the progress on the actions of a brief, once the brief is closed (quick fix
// 2026-12-03-phase10-review-fixes, finding 2, LOW). Two rules:
//   (a) the recipient can always withdraw the consent (share = false) of their own brief with
//       actions, whatever its state, text or validity, and the closed pages they can still reach
//       keep the « Ne plus partager » form while a consent is stored;
//   (b) a recall, a supersession by an accepted newer version and the retention purge clear the
//       consent and the ticks in the same batch, and progressForSender answers nothing for a
//       closed message (recalled, expired, replaced) even before the hourly run.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  markProgress,
  progressForRecipient,
  progressForSender,
  setConsent,
} from "../src/core/action-progress.ts";
import { decideMessage } from "../src/core/messages.ts";
import { purgeClosedMessages } from "../src/core/retention.ts";
import { recallMessage } from "../src/core/sent.ts";
import type { ClaudeAccount } from "./helpers/phase3.ts";
import {
  briefPair,
  committedBrief,
  committedVersion,
  plainBrief,
} from "./helpers/phase10.ts";
import { page, post } from "./helpers/signin.ts";

const ACTIONS = ["Relire la maquette", "Valider le devis"];

async function progressColumns(id: string) {
  return env.DB.prepare(
    "SELECT actions_done, progress_shared_at, progress_updated_at FROM message WHERE id = ?1",
  )
    .bind(id)
    .first<{
      actions_done: number;
      progress_shared_at: number | null;
      progress_updated_at: number | null;
    }>();
}

// A brief with two actions, accepted, one ticked and shared with its sender.
async function sharedBrief(
  a: ClaudeAccount,
  b: ClaudeAccount,
  tag: string,
): Promise<string> {
  const sent = await committedBrief(a, b, {
    brief: plainBrief(tag),
    actions: ACTIONS,
  });
  const t = Date.now();
  expect(
    (await decideMessage(env.DB, sent.messageId, b.id, "accepted", t)).changed,
  ).toBe(true);
  expect(await markProgress(env.DB, sent.messageId, b.id, [1], t + 1)).toBe(
    true,
  );
  expect(await setConsent(env.DB, sent.messageId, b.id, true, t + 2)).toBe(
    true,
  );
  expect(
    await progressForSender(env.DB, sent.messageId, a.id, Date.now()),
  ).not.toBeNull();
  return sent.messageId;
}

describe("(b) a closed brief shows its sender nothing of the progress", () => {
  it("a recall clears the consent and the ticks in its batch", async () => {
    const { a, b } = await briefPair("cc-recall");
    const id = await sharedBrief(a, b, "CC-RECALL");
    expect((await recallMessage(env.DB, id, a.id, Date.now())).changed).toBe(
      true,
    );
    expect(await progressForSender(env.DB, id, a.id, Date.now())).toBeNull();
    const row = await progressColumns(id);
    expect(row?.progress_shared_at).toBeNull();
    expect(row?.actions_done).toBe(0);
    expect(row?.progress_updated_at).toBeNull();
    const detail = await page(`/envois/${id}`, a.cookie);
    expect(detail.response.status).toBe(200);
    expect(detail.text).not.toContain("sur 2 faites");
  });

  it("the acceptance of a newer version clears the consent and the ticks of the erased one", async () => {
    const { a, b } = await briefPair("cc-version");
    const first = await sharedBrief(a, b, "CC-V-ONE");
    const second = await committedVersion(a, first, plainBrief("CC-V-TWO"), {
      actions: ACTIONS,
    });
    expect(
      (
        await decideMessage(
          env.DB,
          second.messageId,
          b.id,
          "accepted",
          Date.now(),
        )
      ).changed,
    ).toBe(true);
    expect(await progressForSender(env.DB, first, a.id, Date.now())).toBeNull();
    const row = await progressColumns(first);
    expect(row?.progress_shared_at).toBeNull();
    expect(row?.actions_done).toBe(0);
  });

  it("an expired brief answers nothing at read time, and the hourly purge clears its consent", async () => {
    const { a, b } = await briefPair("cc-expiry");
    const id = await sharedBrief(a, b, "CC-EXPIRY");
    const now = Date.now();
    await env.DB.prepare("UPDATE message SET expires_at = ?2 WHERE id = ?1")
      .bind(id, now - 1)
      .run();
    // Before the hourly run: the state is still « accepted » in the row, the validity is over.
    expect(await progressForSender(env.DB, id, a.id, now)).toBeNull();
    await purgeClosedMessages(env.DB, now);
    const row = await progressColumns(id);
    expect(row?.progress_shared_at).toBeNull();
    expect(row?.actions_done).toBe(0);
  });

  it("the hourly purge also clears a consent left on a closed or replaced row by an earlier release", async () => {
    const { a, b } = await briefPair("cc-legacy");
    const id = await sharedBrief(a, b, "CC-LEGACY");
    expect((await recallMessage(env.DB, id, a.id, Date.now())).changed).toBe(
      true,
    );
    // The state of a row recalled before this fix: the consent and the ticks stayed.
    await env.DB.prepare(
      "UPDATE message SET progress_shared_at = ?2, actions_done = 1 WHERE id = ?1",
    )
      .bind(id, Date.now())
      .run();
    await purgeClosedMessages(env.DB, Date.now());
    const row = await progressColumns(id);
    expect(row?.progress_shared_at).toBeNull();
    expect(row?.actions_done).toBe(0);
  });
});

describe("(a) the recipient can always withdraw the consent", () => {
  it("withdraws on a recalled, expired or replaced brief, never grants there", async () => {
    const { a, b } = await briefPair("cc-withdraw");
    const recalled = await sharedBrief(a, b, "CC-W-RECALL");
    await recallMessage(env.DB, recalled, a.id, Date.now());
    // A consent left by an earlier release on the recalled row.
    await env.DB.prepare(
      "UPDATE message SET progress_shared_at = ?2 WHERE id = ?1",
    )
      .bind(recalled, Date.now())
      .run();
    expect(await setConsent(env.DB, recalled, b.id, false, Date.now())).toBe(
      true,
    );
    expect((await progressColumns(recalled))?.progress_shared_at).toBeNull();
    // Granting stays limited to an open brief.
    expect(await setConsent(env.DB, recalled, b.id, true, Date.now())).toBe(
      false,
    );

    const expired = await sharedBrief(a, b, "CC-W-EXPIRED");
    await env.DB.prepare("UPDATE message SET expires_at = ?2 WHERE id = ?1")
      .bind(expired, Date.now() - 1)
      .run();
    expect(await setConsent(env.DB, expired, b.id, false, Date.now())).toBe(
      true,
    );
    expect((await progressColumns(expired))?.progress_shared_at).toBeNull();
  });

  it("nobody else withdraws: the sender, a stranger and a brief without actions change nothing", async () => {
    const { a, b } = await briefPair("cc-others");
    const { a: stranger } = await briefPair("cc-others-x");
    const id = await sharedBrief(a, b, "CC-OTHERS");
    expect(await setConsent(env.DB, id, a.id, false, Date.now())).toBe(false);
    expect(await setConsent(env.DB, id, stranger.id, false, Date.now())).toBe(
      false,
    );
    expect((await progressColumns(id))?.progress_shared_at).not.toBeNull();
    const plain = await committedBrief(a, b, { brief: plainBrief("CC-PLAIN") });
    await decideMessage(env.DB, plain.messageId, b.id, "accepted", Date.now());
    expect(
      await setConsent(env.DB, plain.messageId, b.id, false, Date.now()),
    ).toBe(false);
  });

  it("the expired page keeps the « Ne plus partager » form while a consent is stored, and the POST withdraws it", async () => {
    const { a, b } = await briefPair("cc-page");
    const id = await sharedBrief(a, b, "CC-PAGE");
    await env.DB.prepare("UPDATE message SET expires_at = ?2 WHERE id = ?1")
      .bind(id, Date.now() - 1)
      .run();
    const closed = await page(`/messages/${id}`, b.cookie);
    expect(closed.response.status).toBe(404);
    expect(closed.text).toContain("Ne plus partager");
    expect(closed.html).toContain(`action="/messages/${id}/avancement"`);
    expect(closed.text).not.toContain("CC-PAGE");

    const stop = await post(
      `/messages/${id}/avancement`,
      { partager: "0" },
      { cookie: b.cookie },
    );
    expect(stop.status).toBe(303);
    expect(stop.headers.get("location")).toBe(
      `/messages/${id}?msg=avancement-arrete#actions`,
    );
    expect((await progressColumns(id))?.progress_shared_at).toBeNull();
    expect((await progressForRecipient(env.DB, id, b.id))?.sharedAt).toBeNull();
    const after = await page(`/messages/${id}?msg=avancement-arrete`, b.cookie);
    expect(after.text).toContain("Vous ne partagez plus l'avancement.");
    expect(after.text).not.toContain("Ne plus partager");
  });

  it("the replaced page keeps the form for a consent left by an earlier release", async () => {
    const { a, b } = await briefPair("cc-replaced");
    const first = await sharedBrief(a, b, "CC-R-ONE");
    const second = await committedVersion(a, first, plainBrief("CC-R-TWO"));
    await decideMessage(env.DB, second.messageId, b.id, "accepted", Date.now());
    await env.DB.prepare(
      "UPDATE message SET progress_shared_at = ?2 WHERE id = ?1",
    )
      .bind(first, Date.now())
      .run();
    const replaced = await page(`/messages/${first}`, b.cookie);
    expect(replaced.text).toContain("Ne plus partager");
    expect(replaced.html).toContain(`action="/messages/${first}/avancement"`);
  });
});
