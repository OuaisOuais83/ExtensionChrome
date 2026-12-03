// The read-time state rule and the sent-messages core (plan 05-01): effectiveState and isRecallable
// as pure functions, listSent and getSentView over seeded messages, recallMessage's outcomes
// without the web. The pages and the whole recall path are in recall-tracer.test.ts.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import {
  effectiveState,
  isRecallable,
  MESSAGE_ID_PATTERN,
} from "../src/core/message-state.ts";
import {
  getSentView,
  listSent,
  recallMessage,
  SENT_PAGE_SIZE,
} from "../src/core/sent.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  insertContactPair,
} from "./helpers/phase3.ts";
import { seedAcceptedMessage } from "./helpers/phase4.ts";
import { keyCount, messageRow } from "./helpers/phase5.ts";

const NOW = 1_800_000_000_000;
const FUTURE = NOW + 1000;
const PAST = NOW - 1000;

describe("effectiveState", () => {
  it("keeps the stored word of an open message before its validity ends", () => {
    for (const state of ["delivered", "accepted", "read"]) {
      expect(effectiveState({ state, expires_at: FUTURE }, NOW)).toBe(state);
    }
  });

  it("turns an open message past its validity into expired, at the exact instant", () => {
    for (const state of ["delivered", "accepted", "read"]) {
      expect(effectiveState({ state, expires_at: NOW }, NOW)).toBe("expired");
      expect(effectiveState({ state, expires_at: PAST }, NOW)).toBe("expired");
    }
  });

  it("keeps refused, recalled and expired as they are, whatever the date", () => {
    for (const state of ["refused", "recalled", "expired"]) {
      expect(effectiveState({ state, expires_at: PAST }, NOW)).toBe(state);
      expect(effectiveState({ state, expires_at: FUTURE }, NOW)).toBe(state);
    }
  });

  it("never reports an unknown word as open", () => {
    expect(effectiveState({ state: "pending", expires_at: FUTURE }, NOW)).toBe(
      "expired",
    );
  });
});

describe("isRecallable", () => {
  it("allows a delivered or accepted message nobody has read, while it is valid", () => {
    expect(
      isRecallable(
        {
          state: "delivered",
          read_at: null,
          expires_at: FUTURE,
          version_no: null,
        },
        NOW,
      ),
    ).toBe(true);
    expect(
      isRecallable(
        {
          state: "accepted",
          read_at: null,
          expires_at: FUTURE,
          version_no: null,
        },
        NOW,
      ),
    ).toBe(true);
  });

  // Quick fix 2026-12-03 (finding 1): a version is recallable only before its acceptance.
  it("allows a version only while it is delivered", () => {
    expect(
      isRecallable(
        {
          state: "delivered",
          read_at: null,
          expires_at: FUTURE,
          version_no: 2,
        },
        NOW,
      ),
    ).toBe(true);
    expect(
      isRecallable(
        { state: "accepted", read_at: null, expires_at: FUTURE, version_no: 2 },
        NOW,
      ),
    ).toBe(false);
  });

  it("refuses every other case", () => {
    const cases: Array<{
      state: string;
      read_at: number | null;
      expires_at: number;
    }> = [
      { state: "read", read_at: 5, expires_at: FUTURE },
      { state: "accepted", read_at: 5, expires_at: FUTURE },
      { state: "delivered", read_at: null, expires_at: PAST },
      { state: "delivered", read_at: null, expires_at: NOW },
      { state: "refused", read_at: null, expires_at: FUTURE },
      { state: "recalled", read_at: null, expires_at: FUTURE },
      { state: "expired", read_at: null, expires_at: FUTURE },
    ];
    for (const row of cases) {
      expect(
        isRecallable({ ...row, version_no: null }, NOW),
        JSON.stringify(row),
      ).toBe(false);
    }
  });
});

describe("the message id format", () => {
  it("matches msg_ and 22 base64url characters only", () => {
    expect(MESSAGE_ID_PATTERN.test("msg_AbCdEfGhIjKlMnOpQrStUv")).toBe(true);
    for (const bad of [
      "",
      "msg_",
      "msg_AbCdEfGhIjKlMnOpQrStU",
      "msg_AbCdEfGhIjKlMnOpQrStUvW",
      "ct_AbCdEfGhIjKlMnOpQrStUv",
      "msg_AbCdEfGhIjKlMnOpQrSt/v",
      " msg_AbCdEfGhIjKlMnOpQrStUv",
    ]) {
      expect(MESSAGE_ID_PATTERN.test(bad), bad).toBe(false);
    }
  });
});

describe("the sent-messages core", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;
  let c: ClaudeAccount;

  beforeAll(async () => {
    a = await accountWithClaude("p5-sent-a", "Alice Expéditrice");
    b = await accountWithClaude("p5-sent-b", "Bruno Choisi");
    c = await accountWithClaude("p5-sent-c", "Carole Inconnue");
    await insertContactPair(a.id, b.id);
  });

  it("lists the sender's messages newest first, through the read-time rule", async () => {
    const t = Date.now();
    const older = await seedAcceptedMessage(a.id, b.id, {
      title: "t",
      body: "b",
      state: "delivered",
      createdAt: t - 5000,
    });
    const newer = await seedAcceptedMessage(a.id, b.id, {
      title: "t",
      body: "b",
      state: "accepted",
      createdAt: t - 1000,
    });
    const lapsed = await seedAcceptedMessage(a.id, b.id, {
      title: "t",
      body: "b",
      state: "delivered",
      createdAt: t - 9000,
      expiresAt: t - 1,
    });
    const { rows, more } = await listSent(env.DB, a.id, t);
    expect(more).toBe(false);
    expect(rows.map((row) => row.id)).toEqual([newer, older, lapsed]);
    const byId = new Map(rows.map((row) => [row.id, row]));
    expect(byId.get(newer)?.state).toBe("accepted");
    expect(byId.get(newer)?.recallable).toBe(true);
    // Stored « delivered », past its validity: expired and not recallable, hourly run or not.
    expect(byId.get(lapsed)?.state).toBe("expired");
    expect(byId.get(lapsed)?.recallable).toBe(false);
    expect(byId.get(older)?.recipientEmail).toBe(b.email);
    expect(byId.get(older)?.recipientName).toBe("Bruno Choisi");
    // Nothing of the payload is in a row.
    expect(Object.keys(byId.get(older) ?? {})).not.toContain("ciphertext");
    // Another account lists nothing of A's.
    expect((await listSent(env.DB, c.id, t)).rows).toEqual([]);
  });

  it("lists at most fifty and says there are more", async () => {
    const sender = await accountWithClaude("p5-sent-many", "Beaucoup");
    const recipient = await accountWithClaude("p5-sent-many-r", "Reçoit");
    await insertContactPair(sender.id, recipient.id);
    const t = Date.now();
    for (let index = 0; index < SENT_PAGE_SIZE + 1; index += 1) {
      await seedAcceptedMessage(sender.id, recipient.id, {
        title: "t",
        body: "b",
        state: "delivered",
        createdAt: t - index,
      });
    }
    const { rows, more } = await listSent(env.DB, sender.id, t);
    expect(rows).toHaveLength(SENT_PAGE_SIZE);
    expect(more).toBe(true);
  });

  it("gives a view to the sender only, and null to the recipient, a stranger and a malformed id", async () => {
    const id = await seedAcceptedMessage(a.id, b.id, {
      title: "t",
      body: "b",
      state: "delivered",
    });
    const now = Date.now();
    expect((await getSentView(env.DB, id, a.id, now))?.id).toBe(id);
    expect(await getSentView(env.DB, id, b.id, now)).toBeNull();
    expect(await getSentView(env.DB, id, c.id, now)).toBeNull();
    expect(
      await getSentView(env.DB, "msg_AAAAAAAAAAAAAAAAAAAAAA", a.id, now),
    ).toBeNull();
    expect(await getSentView(env.DB, "not-an-id", a.id, now)).toBeNull();
  });

  it("drops the chosen name once the recipient is no longer an active contact", async () => {
    const sender = await accountWithClaude("p5-sent-name", "Nom Test");
    const recipient = await accountWithClaude("p5-sent-name-r", "Nom Choisi");
    await insertContactPair(sender.id, recipient.id);
    const id = await seedAcceptedMessage(sender.id, recipient.id, {
      title: "t",
      body: "b",
      state: "delivered",
    });
    const now = Date.now();
    expect((await getSentView(env.DB, id, sender.id, now))?.recipientName).toBe(
      "Nom Choisi",
    );
    await env.DB.prepare(
      "UPDATE contact SET status = 'removed' WHERE owner_id = ?1 AND contact_user_id = ?2",
    )
      .bind(sender.id, recipient.id)
      .run();
    const view = await getSentView(env.DB, id, sender.id, now);
    expect(view?.recipientActive).toBe(false);
    expect(view?.recipientName).toBeNull();
    // The message itself is still listed with the verified address.
    expect(view?.recipientEmail).toBe(recipient.email);
  });

  it("reports why a recall changed nothing", async () => {
    const now = Date.now();
    const readId = await seedAcceptedMessage(a.id, b.id, {
      title: "t",
      body: "b",
      state: "read",
    });
    const refusedId = await seedAcceptedMessage(a.id, b.id, {
      title: "t",
      body: "b",
      state: "refused",
    });
    const lapsedId = await seedAcceptedMessage(a.id, b.id, {
      title: "t",
      body: "b",
      state: "delivered",
      createdAt: now - 9000,
      expiresAt: now - 1,
    });
    expect(await recallMessage(env.DB, readId, a.id, now)).toEqual({
      changed: false,
      outcome: "too_late",
    });
    expect(await recallMessage(env.DB, refusedId, a.id, now)).toEqual({
      changed: false,
      outcome: "already_closed",
    });
    expect(await recallMessage(env.DB, lapsedId, a.id, now)).toEqual({
      changed: false,
      outcome: "already_closed",
    });
    expect(await recallMessage(env.DB, readId, b.id, now)).toEqual({
      changed: false,
      outcome: "not_found",
    });
    expect(
      await recallMessage(env.DB, "msg_AAAAAAAAAAAAAAAAAAAAAA", a.id, now),
    ).toEqual({ changed: false, outcome: "not_found" });
    expect(await recallMessage(env.DB, "x", a.id, now)).toEqual({
      changed: false,
      outcome: "not_found",
    });
    // Nothing was erased by any of them.
    for (const id of [readId, refusedId, lapsedId]) {
      expect((await messageRow(id))?.ciphertext).not.toBeNull();
      expect(await keyCount(id)).toBe(1);
    }
  });

  it("recalls a seeded delivered message once, and the second call is already_closed", async () => {
    const id = await seedAcceptedMessage(a.id, b.id, {
      title: "t",
      body: "b",
      state: "delivered",
    });
    const now = Date.now();
    expect(await recallMessage(env.DB, id, a.id, now)).toEqual({
      changed: true,
      outcome: "recalled",
    });
    const row = await messageRow(id);
    expect(row?.state).toBe("recalled");
    expect(row?.recalled_at).toBe(now);
    expect(row?.ciphertext).toBeNull();
    expect(await keyCount(id)).toBe(0);
    expect(await recallMessage(env.DB, id, a.id, now + 1)).toEqual({
      changed: false,
      outcome: "already_closed",
    });
    // The recalled message stays in the list, with its own word.
    const view = await getSentView(env.DB, id, a.id, now + 2);
    expect(view?.state).toBe("recalled");
    expect(view?.recallable).toBe(false);
  });

  it("leaves the wraps and the notification of every other message alone", async () => {
    const first = await seedAcceptedMessage(a.id, b.id, {
      title: "t",
      body: "b",
      state: "delivered",
    });
    const second = await seedAcceptedMessage(a.id, b.id, {
      title: "t",
      body: "b",
      state: "delivered",
    });
    await env.DB.prepare(
      `INSERT INTO notification (id, kind, ref_id, user_id, actor_id, state, attempts, created_at)
       VALUES (?1, 'message_received', ?2, ?3, ?4, 'pending', 0, ?5)`,
    )
      .bind(`ntf_${second.slice(4)}`, second, b.id, a.id, Date.now())
      .run();
    expect((await recallMessage(env.DB, first, a.id, Date.now())).changed).toBe(
      true,
    );
    expect(await keyCount(second)).toBe(1);
    expect((await messageRow(second))?.ciphertext).not.toBeNull();
    const note = await env.DB.prepare(
      "SELECT state FROM notification WHERE ref_id = ?1",
    )
      .bind(second)
      .first<{ state: string }>();
    expect(note?.state).toBe("pending");
  });
});
