// Log hygiene over the whole read-and-reply journey (plan 04-12, threat T-04-56): a canary placed
// in a message body, a title, a display name, an e-mail local part and a held request id must not
// appear in any captured log line, and every line is an enum-only event with a route template.
// The journey: send, accept, list_inbox, open_message, held send, GET of the confirmation, POST
// envoyer and annuler, the list page, the e-mail dispatch, plus the refused paths (cross-origin
// POST, unknown request, a held send to an address that is no contact).
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { testOutbox } from "../src/email/sender.ts";
import { LogEventSchema, ROUTE_TEMPLATES } from "../src/log.ts";
import { captureConsole } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  callTool,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import { openMessage } from "./helpers/phase4.ts";
import { holdThroughTool } from "./helpers/phase4-journey.ts";
import { page, post } from "./helpers/signin.ts";

const BODY_CANARY = "CANARY-LOG-BODY";
const TITLE_CANARY = "CANARY-LOG-TITLE";
const NAME_CANARY = "KANARILOGNOM";
// Lowercase and without separators: it must survive e-mail normalisation to be searchable.
const MAIL_CANARY = "canarylogmail";
const HELD_CANARY = "CANARY-LOG-HELD";

let capture: ReturnType<typeof captureConsole> | null = null;

afterEach(() => {
  capture?.restore();
  capture = null;
});

describe("logs over the read-and-reply journey", () => {
  it("never carry a body, a title, a name, an address or a request id, and stay enum-only", async () => {
    capture = captureConsole();
    const a = await accountWithClaude(
      `${MAIL_CANARY}-a`,
      `${NAME_CANARY} Alice`,
    );
    const b = await accountWithClaude(
      `${MAIL_CANARY}-b`,
      `${NAME_CANARY} Bruno`,
    );
    await insertContactPair(a.id, b.id);

    // A sends; B accepts on the web; B's Claude lists, then reads (which taints the reader).
    const brief = {
      ...sampleBrief(BODY_CANARY),
      title: `Brief ${TITLE_CANARY}`,
    };
    const sent = await callTool(a.token, "send_message", {
      to: b.email,
      ...brief,
    });
    expect(sent.isError).toBe(false);
    const messageId = String(sent.structured?.messageId);
    const accepted = await post(
      `/messages/${messageId}/accepter`,
      {},
      { cookie: b.cookie },
    );
    expect(accepted.status).toBe(303);
    expect((await callTool(b.token, "list_inbox", {})).isError).toBe(false);
    const read = await openMessage(b.token, messageId);
    expect(read.isError).toBe(false);
    expect(read.text).toContain(BODY_CANARY);

    // B's Claude replies: three held requests, each with its own text.
    const reply = (salt: string) => ({
      ...sampleBrief(HELD_CANARY),
      title: `Re ${TITLE_CANARY} ${salt}`,
    });
    const toSend = await holdThroughTool(b, a.email, reply("envoi"));
    const toCancel = await holdThroughTool(b, a.email, reply("annule"));
    const toLeave = await holdThroughTool(b, a.email, reply("reste"));

    // The web side: the confirmation page, both decisions, the list and its flashes.
    expect((await page(toSend.path, b.cookie)).response.status).toBe(200);
    const confirmed = await post(
      `${toSend.path}/envoyer`,
      {},
      { cookie: b.cookie },
    );
    expect(confirmed.status).toBe(303);
    const cancelled = await post(
      `${toCancel.path}/annuler`,
      {},
      { cookie: b.cookie },
    );
    expect(cancelled.status).toBe(303);
    expect((await page("/envois-en-attente", b.cookie)).response.status).toBe(
      200,
    );
    expect(
      (await page("/envois-en-attente?msg=envoye", b.cookie)).response.status,
    ).toBe(200);

    // Refused and unknown paths log too.
    const foreign = await post(
      `${toLeave.path}/envoyer`,
      {},
      { cookie: b.cookie, headers: { Origin: "https://evil.example" } },
    );
    expect(foreign.status).toBe(403);
    expect(
      (await page(`/confirmer/${"0".repeat(32)}`, b.cookie)).response.status,
    ).toBe(404);
    const refused = await callTool(b.token, "send_message", {
      to: "personne@inconnu.invalid",
      ...reply("inconnu"),
    });
    // The session is tainted and the address is no contact: the send is held for the human (plan
    // 06-09), with nothing of the address in the answer's logs.
    expect(refused.isError).toBe(false);
    expect(refused.structured?.status).toBe("pending");
    // A's Claude lists the delivered reply.
    expect((await callTool(a.token, "list_inbox", {})).isError).toBe(false);

    // The e-mail of the held sends leaves after the answer: wait for it, then for its log line.
    const subject = `Un envoi attend votre confirmation sur ${env.PRODUCT_NAME}`;
    await vi.waitFor(
      () => {
        expect(
          testOutbox().filter(
            (mail) => mail.to === b.email && mail.subject === subject,
          ),
        ).toHaveLength(1);
      },
      { timeout: 5000 },
    );
    await vi.waitFor(
      () => {
        expect(
          capture?.lines.some((line) =>
            line.includes('"event":"notification"'),
          ),
        ).toBe(true);
      },
      { timeout: 5000 },
    );

    const lines = capture.lines;
    const text = capture.text();
    expect(lines.length).toBeGreaterThan(20);

    // No canary, no address, no identifier of a message or a held request, anywhere.
    const forbidden = [
      BODY_CANARY,
      TITLE_CANARY,
      NAME_CANARY,
      MAIL_CANARY,
      HELD_CANARY,
      a.email,
      b.email,
      messageId,
      toSend.id,
      toCancel.id,
      toLeave.id,
      "personne@inconnu.invalid",
    ];
    for (const needle of forbidden) {
      expect(text, `a log line carries ${needle.slice(0, 12)}`).not.toContain(
        needle,
      );
    }

    // Every line is JSON, an event of the enum, and when it names a route, a template.
    const events = new Set<string>();
    for (const line of lines) {
      const parsed = LogEventSchema.safeParse(JSON.parse(line));
      expect(
        parsed.success,
        `line outside the schema: ${line.slice(0, 80)}`,
      ).toBe(true);
      if (parsed.success) {
        events.add(parsed.data.event);
        if (parsed.data.route !== undefined) {
          expect(ROUTE_TEMPLATES).toContain(parsed.data.route);
        }
      }
    }
    // The journey did produce the lines of the phase: the proof is not an empty capture.
    for (const event of [
      "tool_outcome",
      "pending_decision",
      "message_decision",
      "notification",
      "http_request",
    ]) {
      expect(events, `no ${event} line over the journey`).toContain(event);
    }
    const routes = lines
      .map((line) => JSON.parse(line) as { route?: string })
      .map((entry) => entry.route);
    expect(routes).toContain("/confirmer/:id/:action");
    expect(routes).toContain("/envois-en-attente");
    expect(routes).toContain("/confirmer/:id");
  });
});
