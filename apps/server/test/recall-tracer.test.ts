// Tracer of phase 5 (plan 05-01, SEND-04): A lists what they sent, opens one message, confirms its
// recall on a dedicated page, and the recall batch erases the content and its key wraps in the same
// transaction, so that B can no longer open it, on the web or in Claude. A message already handed
// to B's Claude cannot be recalled. A recall never touches the read taint or a held send.
// Phase-3 and phase-4 helpers, unique e-mails, a fake Date for the recall time.
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { readAccepted } from "../src/core/messages.ts";
import { keyringFromEnv } from "../src/vault/vault.ts";
import { BASE, captureConsole } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import {
  acceptedMessage,
  openMessage,
  tableSnapshot,
} from "./helpers/phase4.ts";
import {
  forceNotificationPending,
  keyCount,
  messageRow,
  notificationState,
  recallOnWeb,
  sendBrief,
} from "./helpers/phase5.ts";
import { decode, h1Of, page, post } from "./helpers/signin.ts";

const CANARY = "CANARY-05-RECALL";
const NOT_FOUND = "Aucun message accessible avec cet identifiant.";
const BRIEF_TITLE = sampleBrief().title as string;

afterEach(() => {
  vi.useRealTimers();
});

// The ListRow of the message `id` on the list page, or null.
function rowOf(html: string, id: string): string | null {
  const items = html.split('<li class="row card">').slice(1);
  return items.find((item) => item.includes(`href="/envois/${id}"`)) ?? null;
}

function rowTitle(row: string): string {
  return decode(/<h2 class="row-title">(.*?)<\/h2>/s.exec(row)?.[1] ?? "");
}

function tagText(html: string): string[] {
  return [...html.matchAll(/<span class="tag[^"]*">(.*?)<\/span>/gs)].map(
    (match) => decode(match[1]?.replace(/<[^>]*>/g, "") ?? "").trim(),
  );
}

// The page with the signed-in e-mail and the carried path removed: what the 404 answers may differ by.
function normalised(html: string, email: string, id: string): string {
  return html
    .replaceAll(email, "{email}")
    .replaceAll(id, "{id}")
    .replaceAll(/<title>.*?<\/title>/gs, "<title/>");
}

function withoutHidden(html: string): string {
  return html.replace(
    /<input type="hidden" name="next" value="[^"]*"\s*\/?>/g,
    "",
  );
}

function eventsOf(lines: string[], event: string): Record<string, unknown>[] {
  return lines
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter((entry) => entry.event === event);
}

describe("recall tracer", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;
  let c: ClaudeAccount;
  let m1: string;
  let m2: string;
  let m3: string;

  beforeAll(async () => {
    a = await accountWithClaude("p5-tr-a", "Alice Expéditrice");
    b = await accountWithClaude("p5-tr-b", "Bruno Lecteur");
    c = await accountWithClaude("p5-tr-c", "Carole Inconnue");
    await insertContactPair(a.id, b.id);
    // m1: delivered, B has not decided. m2: accepted on the web, not read by Claude. m3: accepted
    // and handed to B's Claude (state read), after which B's Claude asks for a send that is held.
    m1 = (await sendBrief(a, b.email, CANARY)).id;
    m2 = (await acceptedMessage(a, b, sampleBrief("CANARY-05-ACCEPTED"))).id;
    m3 = (await acceptedMessage(a, b, sampleBrief("CANARY-05-READ"))).id;
    const opened = await openMessage(b.token, m3);
    expect(opened.isError).toBe(false);
    const held = await callTool(b.token, "send_message", {
      to: a.email,
      ...sampleBrief("CANARY-05-HELD"),
    });
    expect(held.isError).toBe(false);
  });

  describe("the sender's pages", () => {
    it("sends a signed-out visitor to the sign-in page and back", async () => {
      for (const path of [
        "/envois",
        `/envois/${m1}`,
        `/envois/${m1}/rappeler`,
      ]) {
        const { response } = await page(path);
        expect(response.status, path).toBe(302);
        expect(response.headers.get("Location"), path).toBe(
          `/connexion?next=${encodeURIComponent(path)}`,
        );
      }
    });

    it("lists what A sent with the recipient's verified e-mail and a status Tag, and no brief text", async () => {
      const { response, html, text } = await page("/envois", a.cookie);
      expect(response.status).toBe(200);
      expect(h1Of(html)).toBe("Messages envoyés");
      const row = rowOf(html, m1);
      expect(row).not.toBeNull();
      expect(rowTitle(row as string)).toBe(b.email);
      expect(tagText(row as string)).toContain("Livré");
      expect(decode(row as string)).toContain("Voir l'envoi");
      expect(row).toContain(`href="/envois/${m1}"`);
      // The accepted and the read message carry their own words.
      expect(tagText(rowOf(html, m2) as string)).toContain("Accepté");
      expect(tagText(rowOf(html, m3) as string)).toContain("Transmis à Claude");
      // Never a title, an excerpt or a canary of the brief (D13).
      expect(text).not.toContain(BRIEF_TITLE);
      expect(html).not.toContain("CANARY-05");
      expect(response.headers.get("Cache-Control")).toBe(
        "no-store, no-transform",
      );
    });

    it("shows one sent message with the recipient, its state and the recall link", async () => {
      const { response, html, text } = await page(`/envois/${m1}`, a.cookie);
      expect(response.status).toBe(200);
      expect(h1Of(html)).toBe("Message envoyé");
      expect(text).toContain(b.email);
      expect(tagText(html)).toContain("Livré");
      expect(html).toContain(`href="/envois/${m1}/rappeler"`);
      expect(text).toContain("Rappeler ce message");
      // 05-02: the text that was sent is shown on this page, in the Claude-written box only.
      expect(html).toContain("CANARY-05-RECALL");
      expect(
        html
          .replace(/<section class="untrusted"[\s\S]*?<\/section>/g, "")
          .includes("CANARY-05"),
      ).toBe(false);
      // A message that reached B's Claude offers no recall link.
      const read = await page(`/envois/${m3}`, a.cookie);
      expect(read.response.status).toBe(200);
      expect(read.html).not.toContain(`/envois/${m3}/rappeler`);
      expect(tagText(read.html)).toContain("Transmis à Claude");
    });

    it("answers the same 404 to the recipient, a stranger, an unknown and a malformed id", async () => {
      const unknown = "msg_AAAAAAAAAAAAAAAAAAAAAA";
      const asRecipient = await page(`/envois/${m1}`, b.cookie);
      const asStranger = await page(`/envois/${m1}`, c.cookie);
      const asUnknown = await page(`/envois/${unknown}`, a.cookie);
      const asMalformed = await page("/envois/not-an-id", a.cookie);
      for (const answer of [asRecipient, asStranger, asUnknown, asMalformed]) {
        expect(answer.response.status).toBe(404);
        expect(h1Of(answer.html)).toBe("Ce message est introuvable");
        expect(answer.html).not.toContain("CANARY-05");
        expect(answer.html).not.toContain(BRIEF_TITLE);
      }
      expect(normalised(asRecipient.html, b.email, m1)).toBe(
        normalised(asStranger.html, c.email, m1),
      );
      expect(normalised(asRecipient.html, b.email, m1)).toBe(
        normalised(asUnknown.html, a.email, unknown),
      );
      expect(withoutHidden(normalised(asRecipient.html, b.email, m1))).toBe(
        withoutHidden(normalised(asMalformed.html, a.email, "not-an-id")),
      );
      // The recall confirmation page answers the same way.
      const recallAsRecipient = await page(`/envois/${m1}/rappeler`, b.cookie);
      expect(recallAsRecipient.response.status).toBe(404);
      expect(h1Of(recallAsRecipient.html)).toBe("Ce message est introuvable");
    });

    it("asks for confirmation on its own page: the recipient, the safe option first, a red button second", async () => {
      const { response, html, text } = await page(
        `/envois/${m1}/rappeler`,
        a.cookie,
      );
      expect(response.status).toBe(200);
      expect(h1Of(html)).toBe("Rappeler ce message ?");
      expect(text).toContain(b.email);
      // Focus shell: no navigation.
      expect(html).not.toContain('<nav class="nav"');
      const keep = html.indexOf("Garder le message");
      const form = html.indexOf(
        `<form method="post" action="/envois/${m1}/rappeler"`,
      );
      expect(keep).toBeGreaterThan(-1);
      expect(form).toBeGreaterThan(keep);
      expect(html).toContain(`href="/envois/${m1}"`);
      const button =
        /<button class="btn btn--danger"[^>]*>(.*?)<\/button>/s.exec(
          html.slice(form),
        );
      expect(decode(button?.[1] ?? "")).toBe("Rappeler le message");
      // No hidden field: the target is in the path.
      expect(html.slice(form, html.indexOf("</form>", form))).not.toContain(
        'type="hidden"',
      );
      expect(html).not.toContain("CANARY-05");
    });

    it("never writes on a GET: ten visits of the three pages leave the tables identical", async () => {
      const tables = ["message", "message_key", "notification"];
      const before = await tableSnapshot(tables);
      for (let visit = 0; visit < 10; visit += 1) {
        await page("/envois", a.cookie);
        await page(`/envois/${m1}`, a.cookie);
        await page(`/envois/${m1}/rappeler`, a.cookie);
      }
      expect(await tableSnapshot(tables)).toBe(before);
    });
  });

  describe("the recall", () => {
    it("refuses a POST that is not from this site: 403, nothing changes, one logged event", async () => {
      const before = await tableSnapshot([
        "message",
        "message_key",
        "notification",
      ]);
      const capture = captureConsole();
      let response: Response;
      try {
        response = await recallOnWeb(a, m1, { origin: null });
        const events = eventsOf(capture.lines, "message_recall");
        expect(events).toEqual([
          { event: "message_recall", recallOutcome: "origin_refused" },
        ]);
      } finally {
        capture.restore();
      }
      expect(response.status).toBe(403);
      expect(response.headers.get("Location")).toBeNull();
      expect(
        await tableSnapshot(["message", "message_key", "notification"]),
      ).toBe(before);
      // A foreign origin and a cross-site fetch are refused the same way.
      expect(
        (await recallOnWeb(a, m1, { origin: "https://evil.example" })).status,
      ).toBe(403);
      expect(
        (await recallOnWeb(a, m1, { origin: BASE, fetchSite: "cross-site" }))
          .status,
      ).toBe(403);
      expect(
        await tableSnapshot(["message", "message_key", "notification"]),
      ).toBe(before);
    });

    it("changes nothing for a recipient or a stranger who posts the id", async () => {
      const before = await tableSnapshot([
        "message",
        "message_key",
        "notification",
      ]);
      for (const user of [b, c]) {
        const capture = captureConsole();
        try {
          const response = await recallOnWeb(user, m1);
          expect(response.status).toBe(303);
          expect(response.headers.get("Location")).toBe(
            `/envois/${m1}?msg=rappel-impossible`,
          );
          expect(eventsOf(capture.lines, "message_recall")).toEqual([
            { event: "message_recall", recallOutcome: "not_found" },
          ]);
        } finally {
          capture.restore();
        }
      }
      expect(
        await tableSnapshot(["message", "message_key", "notification"]),
      ).toBe(before);
    });

    it("answers the 404 page, with no redirect, to a malformed id", async () => {
      const response = await recallOnWeb(a, "not-an-id");
      expect(response.status).toBe(404);
      expect(response.headers.get("Location")).toBeNull();
      expect(h1Of(await response.text())).toBe("Ce message est introuvable");
    });

    it("erases the content and its wraps and suppresses the pending notification in one batch", async () => {
      expect(await keyCount(m1)).toBe(1);
      await forceNotificationPending("message_received", m1);
      expect(await notificationState("message_received", m1)).toBe("pending");
      const taintBefore = await tableSnapshot(["read_taint", "pending_send"]);
      expect(taintBefore).toContain(b.id);

      vi.useFakeTimers({ toFake: ["Date"] });
      const now = Date.now();
      vi.setSystemTime(now);
      const capture = captureConsole();
      let response: Response;
      try {
        response = await recallOnWeb(a, m1);
        const events = eventsOf(capture.lines, "message_recall");
        expect(events).toHaveLength(1);
        const [event] = events;
        expect(event).toMatchObject({
          event: "message_recall",
          recallOutcome: "recalled",
        });
        // Nothing but the event, the outcome and (at most) the route template.
        expect(
          Object.keys(event ?? {}).every((key) =>
            ["event", "recallOutcome", "route"].includes(key),
          ),
        ).toBe(true);
        expect(capture.text()).not.toContain(m1);
        expect(capture.text()).not.toContain(b.email);
      } finally {
        capture.restore();
        vi.useRealTimers();
      }

      expect(response.status).toBe(303);
      expect(response.headers.get("Location")).toBe(
        `/envois/${m1}?msg=rappele`,
      );
      const row = await messageRow(m1);
      expect(row?.state).toBe("recalled");
      expect(row?.recalled_at).toBe(now);
      expect(row?.purged_at).toBe(now);
      expect(row?.ciphertext).toBeNull();
      expect(await keyCount(m1)).toBe(0);
      expect(await notificationState("message_received", m1)).toBe(
        "suppressed",
      );
      const opened = await readAccepted(env.DB, await keyringFromEnv(env), m1);
      expect(opened.ok).toBe(false);
      // The read window and the held send of B are exactly as they were (UI-SPEC D52).
      expect(await tableSnapshot(["read_taint", "pending_send"])).toBe(
        taintBefore,
      );
    });

    it("leaves B nothing to open: not on the web, not in Claude, not in the list", async () => {
      const web = await page(`/messages/${m1}`, b.cookie);
      expect(web.response.status).toBe(404);
      expect(web.html).not.toContain(CANARY);
      expect(web.html).not.toContain(BRIEF_TITLE);

      const accept = await post(
        `/messages/${m1}/accepter`,
        {},
        { cookie: b.cookie },
      );
      expect(accept.status).toBe(303);
      expect((await messageRow(m1))?.state).toBe("recalled");

      const opened = await openMessage(b.token, m1);
      expect(opened.isError).toBe(true);
      expect(opened.blocks[0]).toBe(NOT_FOUND);
      expect(opened.text).not.toContain(CANARY);

      const listed = await callTool(b.token, "list_inbox", {});
      expect(listed.isError).toBe(false);
      expect(listed.text).not.toContain(m1);
      expect(listed.text).not.toContain(CANARY);

      // The web inbox keeps the row, as « Rappelé » (05-03 split « Indisponible » into « Rappelé »
      // and « Expiré »): it is no longer « À décider » and offers no way to read.
      const inbox = await page("/messages", b.cookie);
      const row = inbox.html
        .split('<li class="row card">')
        .find((item) => item.includes(`href="/messages/${m1}"`));
      expect(row).toBeDefined();
      expect(decode(row ?? "")).toContain("Rappelé");
      expect(decode(row ?? "")).not.toContain("Indisponible");
      expect(decode(row ?? "")).not.toContain("À décider");
      expect(inbox.html).not.toContain(CANARY);
    });

    it("shows A the recalled state, offers no second recall and answers rappel-impossible to a repeat", async () => {
      const detail = await page(`/envois/${m1}`, a.cookie);
      expect(detail.response.status).toBe(200);
      expect(tagText(detail.html)).toContain("Rappelé");
      expect(detail.html).not.toContain(`/envois/${m1}/rappeler`);
      const flashed = await page(`/envois/${m1}?msg=rappele`, a.cookie);
      expect(flashed.text).toContain("Message rappelé.");
      expect(
        tagText(rowOf((await page("/envois", a.cookie)).html, m1) as string),
      ).toContain("Rappelé");

      const confirmation = await page(`/envois/${m1}/rappeler`, a.cookie);
      expect(confirmation.response.status).toBe(303);
      expect(confirmation.response.headers.get("Location")).toBe(
        `/envois/${m1}`,
      );

      const before = await tableSnapshot([
        "message",
        "message_key",
        "notification",
      ]);
      const again = await recallOnWeb(a, m1);
      expect(again.status).toBe(303);
      expect(again.headers.get("Location")).toBe(
        `/envois/${m1}?msg=rappel-impossible`,
      );
      expect(
        await tableSnapshot(["message", "message_key", "notification"]),
      ).toBe(before);
      const info = await page(`/envois/${m1}?msg=rappel-impossible`, a.cookie);
      expect(info.text).toContain("Le message n'a pas pu être rappelé");
    });

    it("recalls an accepted message the same way, and B can open it no more", async () => {
      expect((await messageRow(m2))?.state).toBe("accepted");
      expect((await messageRow(m2))?.read_at).toBeNull();
      const taintBefore = await tableSnapshot(["read_taint", "pending_send"]);
      const response = await recallOnWeb(a, m2);
      expect(response.status).toBe(303);
      expect(response.headers.get("Location")).toBe(
        `/envois/${m2}?msg=rappele`,
      );
      const row = await messageRow(m2);
      expect(row?.state).toBe("recalled");
      expect(row?.ciphertext).toBeNull();
      expect(await keyCount(m2)).toBe(0);
      expect(await tableSnapshot(["read_taint", "pending_send"])).toBe(
        taintBefore,
      );
      const opened = await openMessage(b.token, m2);
      expect(opened.isError).toBe(true);
      expect(opened.blocks[0]).toBe(NOT_FOUND);
      expect((await page(`/messages/${m2}`, b.cookie)).response.status).toBe(
        404,
      );
    });

    it("cannot recall what B's Claude has already received: rappel-impossible, nothing changes", async () => {
      const before = await messageRow(m3);
      expect(before?.state).toBe("read");
      const snapshot = await tableSnapshot([
        "message",
        "message_key",
        "notification",
        "read_taint",
        "pending_send",
      ]);
      const response = await recallOnWeb(a, m3);
      expect(response.status).toBe(303);
      expect(response.headers.get("Location")).toBe(
        `/envois/${m3}?msg=rappel-impossible`,
      );
      const after = await messageRow(m3);
      expect(after?.state).toBe("read");
      expect(after?.ciphertext).not.toBeNull();
      expect(await keyCount(m3)).toBe(1);
      expect(
        await tableSnapshot([
          "message",
          "message_key",
          "notification",
          "read_taint",
          "pending_send",
        ]),
      ).toBe(snapshot);
      // The confirmation page of a message that is no longer recallable goes back to the message.
      const confirmation = await page(`/envois/${m3}/rappeler`, a.cookie);
      expect(confirmation.response.status).toBe(303);
      expect(confirmation.response.headers.get("Location")).toBe(
        `/envois/${m3}`,
      );
    });
  });
});
