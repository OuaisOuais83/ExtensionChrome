// Log hygiene over every phase-5 journey (plan 05-09, threat T-05-41): a canary placed in a message
// body, a title, a display name, an e-mail local part and the identifiers of messages, contacts and
// links must not appear in any captured log line, and every line is an enum-only event with a
// route template. The journeys: send, list_sent, the sender's pages, recall (and the refused ones:
// too late, twice, cross-origin, unknown), resend, delete, block, unblock, a blocked person's
// link, a silenced claim, the hourly run and the e-mail retry.
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import { retryStuckNotifications } from "../src/core/notify.ts";
import { runEgressMaintenance } from "../src/core/policy/egress.ts";
import { LogEventSchema, ROUTE_TEMPLATES } from "../src/log.ts";
import { captureConsole } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  callTool,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import { person } from "./helpers/phase3-journey.ts";
import { openMessage } from "./helpers/phase4.ts";
import {
  becomeContacts,
  claim,
  contactIdOf,
  endContactOnWeb,
  forceNotificationPending,
  invitationFor,
  recallOnWeb,
} from "./helpers/phase5.ts";
import { page, post } from "./helpers/signin.ts";

const BODY_CANARY = "CANARY-P5LOG-BODY";
const TITLE_CANARY = "CANARY-P5LOG-TITLE";
const NAME_CANARY = "KANARIP5NOM";
// Lowercase and without separators: it must survive e-mail normalisation to be searchable.
const MAIL_CANARY = "canaryp5logmail";

let capture: ReturnType<typeof captureConsole> | null = null;

afterEach(() => {
  capture?.restore();
  capture = null;
});

function brief(salt: string): Record<string, string> {
  return {
    ...sampleBrief(BODY_CANARY),
    title: `Brief ${TITLE_CANARY} ${salt}`,
  };
}

describe("logs over the phase-5 journeys", () => {
  it("never carry a body, a title, a name, an address or an identifier, and stay enum-only", async () => {
    capture = captureConsole();
    const a = await accountWithClaude(
      `${MAIL_CANARY}-a`,
      `${NAME_CANARY} Alice`,
    );
    const b = await accountWithClaude(
      `${MAIL_CANARY}-b`,
      `${NAME_CANARY} Bruno`,
    );
    const k = await person(`${MAIL_CANARY}-k`, `${NAME_CANARY} Karim`);
    const l = await person(`${MAIL_CANARY}-l`, `${NAME_CANARY} Lou`);
    await insertContactPair(a.id, b.id);
    const ids: string[] = [];

    // Send, list, and the sender's pages.
    const send = async (salt: string): Promise<string> => {
      const sent = await callTool(a.token, "send_message", {
        to: b.email,
        ...brief(salt),
      });
      expect(sent.isError).toBe(false);
      const id = String(sent.structured?.messageId);
      ids.push(id);
      return id;
    };
    const first = await send("un");
    expect((await callTool(a.token, "list_sent", {})).isError).toBe(false);
    for (const path of [
      "/envois",
      `/envois/${first}`,
      `/envois/${first}/rappeler`,
      "/envois/msg_AAAAAAAAAAAAAAAAAAAAAA",
      "/envois/pas-un-id",
    ]) {
      await page(path, a.cookie);
    }
    // The recipient asking for the sender's page.
    expect((await page(`/envois/${first}`, b.cookie)).response.status).toBe(
      404,
    );

    // Recall, and the refused recalls: twice, cross-origin, unknown.
    expect((await recallOnWeb(a, first)).status).toBe(303);
    expect((await recallOnWeb(a, first)).status).toBe(303);
    expect(
      (await recallOnWeb(a, first, { origin: "https://evil.example" })).status,
    ).toBe(403);
    expect((await recallOnWeb(a, "msg_AAAAAAAAAAAAAAAAAAAAAA")).status).toBe(
      303,
    );

    // Resend of the same brief: a new message. A third one is read, then recalled too late.
    const again = await send("un");
    expect(again).not.toBe(first);
    const third = await send("trois");
    expect(
      (await post(`/messages/${third}/accepter`, {}, { cookie: b.cookie }))
        .status,
    ).toBe(303);
    expect((await openMessage(b.token, third)).isError).toBe(false);
    expect((await recallOnWeb(a, third)).status).toBe(303);
    // The recipient's Claude after a recall.
    expect((await openMessage(b.token, first)).isError).toBe(true);

    // Contacts: delete, block, a blocked person's link, a silenced claim, unblock.
    await becomeContacts(a, k);
    await becomeContacts(a, l);
    const kLink = await invitationFor(k);
    const lLink = await invitationFor(l);
    const aLink = await invitationFor(a);
    const ctK = await contactIdOf(a.id, k.id);
    const ctL = await contactIdOf(a.id, l.id);
    const ctB = await contactIdOf(a.id, b.id);
    for (const path of [
      `/contacts/${ctK}`,
      `/contacts/${ctK}/supprimer`,
      `/contacts/${ctK}/bloquer`,
      `/contacts/${ctL}`,
    ]) {
      expect((await page(path, a.cookie)).response.status).toBe(200);
    }
    expect((await endContactOnWeb(a, ctK, "supprimer")).status).toBe(303);
    expect((await endContactOnWeb(a, ctK, "supprimer")).status).toBe(303);
    expect(
      (
        await endContactOnWeb(a, ctB, "bloquer", {
          origin: "https://evil.example",
        })
      ).status,
    ).toBe(403);
    expect((await endContactOnWeb(a, ctL, "bloquer")).status).toBe(303);
    expect((await page(lLink.path, a.cookie)).response.status).toBe(200);
    expect(
      (await post(`${lLink.path}/accepter`, {}, { cookie: a.cookie })).status,
    ).toBe(200);
    expect((await claim(l, aLink.path)).status).toBe(303);
    expect((await page(`/contacts/${ctL}`, a.cookie)).response.status).toBe(
      200,
    );
    expect((await page(kLink.path, a.cookie)).response.status).toBe(200);
    expect((await endContactOnWeb(a, ctL, "debloquer")).status).toBe(303);
    expect((await endContactOnWeb(a, ctL, "debloquer")).status).toBe(303);
    expect((await page("/contacts", a.cookie)).response.status).toBe(200);

    // The e-mail retry: the arrival notice of the resent message is stuck, then sent.
    await forceNotificationPending("message_received", again);
    await env.DB.prepare(
      "UPDATE notification SET created_at = ?1 WHERE kind = 'message_received' AND ref_id = ?2",
    )
      .bind(Date.now() - 10 * 60 * 1000, again)
      .run();
    await retryStuckNotifications(env, Date.now());
    // The hourly run, a month on: erasure, alignment and the closing of unconfirmed requests.
    await runEgressMaintenance(env.DB, Date.now() + 31 * 24 * 3600 * 1000);

    const lines = capture.lines;
    const text = capture.text();
    expect(lines.length).toBeGreaterThan(30);

    const forbidden = [
      BODY_CANARY,
      TITLE_CANARY,
      NAME_CANARY,
      MAIL_CANARY,
      a.email,
      b.email,
      k.email,
      l.email,
      ...ids,
      ctK,
      ctL,
      ctB,
      kLink.id,
      lLink.id,
      aLink.id,
      ...[kLink.path, lLink.path, aLink.path].map((path) => path.slice(-43)),
      "msg_AAAAAAAAAAAAAAAAAAAAAA",
      "pas-un-id",
    ];
    for (const needle of forbidden) {
      expect(text, `a log line carries ${needle.slice(0, 12)}`).not.toContain(
        needle,
      );
    }

    // Every line is JSON, an event of the enum, and when it names a route, a template.
    const events = new Set<string>();
    const routes = new Set<string>();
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
          routes.add(parsed.data.route);
        }
      }
    }
    // The journeys did produce the lines of the phase: the proof is not an empty capture.
    for (const event of [
      "tool_outcome",
      "message_recall",
      "contact_change",
      "purge",
      "http_request",
      "notification",
    ]) {
      expect(events, `no ${event} line over the journeys`).toContain(event);
    }
    for (const route of [
      "/envois",
      "/envois/:id",
      "/envois/:id/:action",
      "/contacts/:id",
      "/contacts/:id/:action",
    ]) {
      expect(routes, `no line for ${route}`).toContain(route);
    }

    // The outcomes of the refused paths are logged as enum values, nothing else of them.
    const recalls = lines
      .map(
        (line) => JSON.parse(line) as { event: string; recallOutcome?: string },
      )
      .filter((entry) => entry.event === "message_recall")
      .map((entry) => entry.recallOutcome);
    for (const outcome of [
      "recalled",
      "already_closed",
      "origin_refused",
      "not_found",
      "too_late",
    ]) {
      expect(recalls, `no recall outcome ${outcome}`).toContain(outcome);
    }
  });
});
