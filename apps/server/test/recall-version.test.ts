// A version of a brief is recallable only before its recipient accepts it (quick fix
// 2026-12-03-phase10-review-fixes, finding 1, MEDIUM). Accepting a version erases the text of the
// earlier ones (plan 10-07, G12): a recall of the accepted version afterwards would leave the
// recipient with nothing, including a version their Claude had read and that could no longer be
// recalled. So a version (version_no not null) is recalled only while it is « delivered »; a root
// brief keeps its phase-5 rule (delivered or accepted, not read). The statement and the pages agree.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  decideMessage,
  getRecipientView,
  markTransmitted,
} from "../src/core/messages.ts";
import { getSentView, recallMessage } from "../src/core/sent.ts";
import {
  briefPair,
  committedBrief,
  committedVersion,
  plainBrief,
} from "./helpers/phase10.ts";
import { page } from "./helpers/signin.ts";

async function stateOf(id: string) {
  return env.DB.prepare(
    "SELECT state, ciphertext IS NULL AS gone, superseded_at FROM message WHERE id = ?1",
  )
    .bind(id)
    .first<{ state: string; gone: number; superseded_at: number | null }>();
}

describe("recall of a version (finding 1)", () => {
  it("refuses to recall an accepted version: the read earlier version it erased is not wiped out with it", async () => {
    const { a, b } = await briefPair("rv-accepted");
    const v1 = await committedBrief(a, b, { brief: plainBrief("RV-ONE") });
    const t0 = Date.now();
    expect(
      (await decideMessage(env.DB, v1.messageId, b.id, "accepted", t0))
        .changed,
    ).toBe(true);
    expect(await markTransmitted(env.DB, v1.messageId, b.id, t0 + 1)).toBe(
      true,
    );
    // Read by Claude: version 1 cannot be recalled.
    expect(
      (await recallMessage(env.DB, v1.messageId, a.id, t0 + 2)).changed,
    ).toBe(false);
    const v2 = await committedVersion(a, v1.messageId, plainBrief("RV-TWO"));
    const t1 = Date.now();
    expect(
      (await decideMessage(env.DB, v2.messageId, b.id, "accepted", t1))
        .changed,
    ).toBe(true);
    // The acceptance erased version 1; version 2 is accepted, unread.
    const sent = await getSentView(env.DB, v2.messageId, a.id, t1 + 1);
    expect(sent?.state).toBe("accepted");
    expect(sent?.recallable).toBe(false);

    const recall = await recallMessage(env.DB, v2.messageId, a.id, t1 + 2);
    expect(recall.changed).toBe(false);
    expect(recall.outcome).toBe("too_late");
    expect((await stateOf(v2.messageId))?.state).toBe("accepted");
    expect((await stateOf(v2.messageId))?.gone).toBe(0);
    const view = await getRecipientView(env.DB, v2.messageId, b.id, t1 + 3);
    expect(view.kind).toBe("accepted");
  });

  it("still recalls a version before its recipient accepts it, and the earlier version stays readable", async () => {
    const { a, b } = await briefPair("rv-delivered");
    const v1 = await committedBrief(a, b, { brief: plainBrief("RV-D-ONE") });
    const t0 = Date.now();
    await decideMessage(env.DB, v1.messageId, b.id, "accepted", t0);
    expect(await markTransmitted(env.DB, v1.messageId, b.id, t0 + 1)).toBe(
      true,
    );
    const v2 = await committedVersion(a, v1.messageId, plainBrief("RV-D-TWO"));
    const t1 = Date.now();
    expect(
      (await getSentView(env.DB, v2.messageId, a.id, t1))?.recallable,
    ).toBe(true);
    const recall = await recallMessage(env.DB, v2.messageId, a.id, t1 + 1);
    expect(recall.outcome).toBe("recalled");
    const first = await stateOf(v1.messageId);
    expect(first?.state).toBe("read");
    expect(first?.gone).toBe(0);
    expect(first?.superseded_at).toBeNull();
  });

  it("keeps the phase-5 rule for a root brief: accepted and unread is recallable", async () => {
    const { a, b } = await briefPair("rv-root");
    const root = await committedBrief(a, b, { brief: plainBrief("RV-ROOT") });
    const t0 = Date.now();
    await decideMessage(env.DB, root.messageId, b.id, "accepted", t0);
    expect(
      (await getSentView(env.DB, root.messageId, a.id, t0 + 1))?.recallable,
    ).toBe(true);
    expect(
      (await recallMessage(env.DB, root.messageId, a.id, t0 + 2)).outcome,
    ).toBe("recalled");
  });

  it("offers no recall on the pages once the version is accepted (sender and recipient)", async () => {
    const { a, b } = await briefPair("rv-pages");
    const v1 = await committedBrief(a, b, { brief: plainBrief("RV-P-ONE") });
    await decideMessage(env.DB, v1.messageId, b.id, "accepted", Date.now());
    const v2 = await committedVersion(a, v1.messageId, plainBrief("RV-P-TWO"));
    // Delivered: the sender may still recall it.
    const before = await page(`/envois/${v2.messageId}`, a.cookie);
    expect(before.html).toContain(`/envois/${v2.messageId}/rappeler`);

    await decideMessage(env.DB, v2.messageId, b.id, "accepted", Date.now());
    const detail = await page(`/envois/${v2.messageId}`, a.cookie);
    expect(detail.response.status).toBe(200);
    expect(detail.html).not.toContain(`/envois/${v2.messageId}/rappeler`);
    const confirm = await page(`/envois/${v2.messageId}/rappeler`, a.cookie);
    expect(confirm.response.status).toBe(303);
    expect(confirm.response.headers.get("location")).toBe(
      `/envois/${v2.messageId}`,
    );
    // The recipient's reading page no longer tells them the sender may recall it.
    const reading = await page(`/messages/${v2.messageId}`, b.cookie);
    expect(reading.response.status).toBe(200);
    expect(reading.text).toContain("RV-P-TWO");
    expect(reading.text).not.toContain("l'expéditeur peut le rappeler");
  });
});
