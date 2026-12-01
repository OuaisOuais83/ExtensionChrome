// Log hygiene over every phase-6 journey (plan 06-12, threat T-06-57): a canary placed in the local
// part of the invited addresses, in the link tokens, the backup codes, both display names, the brief
// and every identifier (invitation, message, request, held send) must not appear in any captured
// log line, and every line is an enum-only event with a route template. The journeys: create,
// replay, another brief while one is pending, refused addresses, a cap, a held send and its
// confirmation, the link page (GET and HEAD), the proof, the claim, refusal, report, retire,
// confirmation, the sender's refusal, the guide, the share page, the backup code, the hourly run
// and the e-mails.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import { runEgressMaintenance } from "../src/core/policy/egress.ts";
import { LogEventSchema, ROUTE_TEMPLATES } from "../src/log.ts";
import { BASE, captureConsole } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  callTool,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import { pendingRows } from "./helpers/phase4.ts";
import {
  ageAccount,
  claimByTool,
  invitationRow,
  inviteByTool,
  proveMailbox,
  seedInvitation,
  taintAccount,
} from "./helpers/phase6.ts";
import { page, post } from "./helpers/signin.ts";

const BODY_CANARY = "CANARY-P6LOG-BODY";
const NAME_CANARY = "KANARIP6NOM";
// Lowercase and without separators: it must survive e-mail normalisation to be searchable.
const MAIL_CANARY = "canaryp6logmail";
const DAY = 24 * 3600 * 1000;

let capture: ReturnType<typeof captureConsole> | null = null;

afterEach(() => {
  capture?.restore();
  capture = null;
});

describe("logs over the phase-6 journeys", { timeout: 180_000 }, () => {
  it("never carry an address, a token, a code, a name, an id or a brief, and stay enum-only", async () => {
    capture = captureConsole();
    const forbidden: string[] = [
      MAIL_CANARY,
      BODY_CANARY,
      NAME_CANARY,
      "Lancement du site",
    ];
    const remember = (...values: Array<string | undefined>): void => {
      for (const value of values) {
        if (value) {
          forbidden.push(value);
        }
      }
    };

    const sender = await accountWithClaude(
      `${MAIL_CANARY}-s`,
      `${NAME_CANARY} Sylvie`,
    );
    await ageAccount(sender.id);
    remember(sender.email);

    // Create, replay, another brief while one is pending, a refused address, the own address.
    const address = `${MAIL_CANARY}-a@relay.invalid`;
    const created = await inviteByTool(sender, address, BODY_CANARY);
    remember(
      address,
      created.token,
      created.code,
      created.code.replaceAll("-", ""),
      created.invitationId,
      created.messageId,
    );
    expect(
      (
        await callTool(sender.token, "send_message", {
          to: address,
          ...sampleBrief(BODY_CANARY),
        })
      ).isError,
    ).toBe(false);
    expect(
      (
        await callTool(sender.token, "send_message", {
          to: address,
          ...sampleBrief(`${BODY_CANARY}-autre`),
        })
      ).isError,
    ).toBe(true);
    expect(
      (
        await callTool(sender.token, "send_message", {
          to: `${MAIL_CANARY}-mal-forme@`,
          ...sampleBrief(BODY_CANARY),
        })
      ).isError,
    ).toBe(true);
    expect(
      (
        await callTool(sender.token, "send_message", {
          to: sender.email,
          ...sampleBrief(BODY_CANARY),
        })
      ).isError,
    ).toBe(true);

    // The link page for scanners and people, the backup code, a wrong code.
    expect((await page(`/i/${created.token}`)).response.status).toBe(200);
    await SELF.fetch(`${BASE}/i/${created.token}`, { method: "HEAD" });
    await page(`/i/${created.token}/refuser`);
    await page(`/i/${created.token}/signaler`);
    await page("/invitation");
    await post("/invitation", { code: "ZZZZ-ZZZZ-ZZZZ" });
    const wrong = `${MAIL_CANARY}-faux@relay.invalid`;
    remember(wrong);
    await post(`/i/${created.token}/code`, { email: wrong });
    await post(`/i/${created.token}/code`, { email: "pas-une-adresse" });

    // Proof, decision, acceptance, the sender's confirmation page and confirmation, the guide.
    const inviteeName = `${NAME_CANARY} Inès`;
    const cookie = await proveMailbox(created.token, address, inviteeName);
    expect((await page(`/i/${created.token}`, cookie)).response.status).toBe(
      200,
    );
    const accepted = await post(`/i/${created.token}/accepter`, {}, { cookie });
    expect(accepted.status).toBe(303);
    const claimedRow = await invitationRow(created.invitationId);
    const requestId = claimedRow?.request_id ?? "";
    remember(requestId);
    await page(`/premiers-pas/${created.invitationId}`, cookie);
    await page(`/partager/${created.invitationId}`, sender.cookie);
    await page(`/contacts/demandes/${requestId}`, sender.cookie);
    await page("/contacts", sender.cookie);
    await page("/envois", sender.cookie);
    await page(`/envois/${created.messageId}`, sender.cookie);
    expect((await callTool(sender.token, "list_sent", {})).isError).toBe(false);
    const confirmed = await post(
      `/contacts/demandes/${requestId}/confirmer`,
      {},
      { cookie: sender.cookie },
    );
    expect(confirmed.status).toBe(303);
    await page(`/premiers-pas/${created.invitationId}`, cookie);
    await page(`/messages/${created.messageId}`, cookie);

    // Refusal, report, retire and the sender's refusal, each on its own invitation.
    const refuse = await seedInvitation({
      senderId: sender.id,
      address: `${MAIL_CANARY}-b@relay.invalid`,
      createdAt: Date.now() - 3 * DAY,
    });
    remember(refuse.address, refuse.token, refuse.id);
    expect((await post(`/i/${refuse.token}/refuser`, {})).status).toBe(303);
    await post(`/i/${refuse.token}/refuser`, {});
    const report = await seedInvitation({
      senderId: sender.id,
      address: `${MAIL_CANARY}-c@relay.invalid`,
      createdAt: Date.now() - 3 * DAY,
    });
    remember(report.address, report.token, report.id);
    await post(`/i/${report.token}/signaler`, {});
    expect(
      (await post(`/i/${report.token}/signaler`, { reason: "spam" })).status,
    ).toBe(303);
    const retireAddress = `${MAIL_CANARY}-d@relay.invalid`;
    const retire = await inviteByTool(sender, retireAddress, BODY_CANARY);
    remember(
      retireAddress,
      retire.token,
      retire.code,
      retire.invitationId,
      retire.messageId,
    );
    await page(`/partager/${retire.invitationId}/retirer`, sender.cookie);
    expect(
      (
        await post(
          `/partager/${retire.invitationId}/retirer`,
          {},
          { cookie: sender.cookie },
        )
      ).status,
    ).toBe(303);
    const declined = await claimByTool(sender, {
      canary: BODY_CANARY,
      name: `${NAME_CANARY} Lou`,
      address: `${MAIL_CANARY}-e@relay.invalid`,
    });
    remember(
      declined.address,
      declined.token,
      declined.code,
      declined.invitationId,
      declined.messageId,
      declined.requestId,
    );
    expect(
      (
        await post(
          `/contacts/demandes/${declined.requestId}/refuser`,
          {},
          { cookie: sender.cookie },
        )
      ).status,
    ).toBe(303);
    await page(`/premiers-pas/${declined.invitationId}`, declined.cookie);

    // A cap: ten invitations within a day, then the eleventh.
    const capped = await accountWithClaude(`${MAIL_CANARY}-cap`, "Cap Plafond");
    await ageAccount(capped.id);
    for (let index = 0; index < 10; index += 1) {
      await seedInvitation({ senderId: capped.id });
    }
    expect(
      (
        await callTool(capped.token, "send_message", {
          to: `${MAIL_CANARY}-f@relay.invalid`,
          ...sampleBrief(BODY_CANARY),
        })
      ).isError,
    ).toBe(true);

    // A held send: a tainted session asks, the human confirms on the web.
    const reader = await accountWithClaude(
      `${MAIL_CANARY}-reader`,
      `${NAME_CANARY} Lecteur`,
    );
    await ageAccount(reader.id);
    await taintAccount(reader.id);
    const heldAddress = `${MAIL_CANARY}-g@relay.invalid`;
    remember(heldAddress);
    const held = await callTool(reader.token, "send_message", {
      to: "Destinataire",
      to_email: heldAddress,
      ...sampleBrief(BODY_CANARY),
    });
    const heldId = /\/confirmer\/([0-9a-f]{32})$/.exec(
      String(held.structured?.confirmationUrl ?? ""),
    )?.[1];
    expect(heldId).toBeDefined();
    remember(heldId);
    for (const row of await pendingRows(reader.id)) {
      remember(String(row.id));
    }
    await page(`/confirmer/${heldId}`, reader.cookie);
    await page("/envois-en-attente", reader.cookie);
    expect(
      (
        await post(
          `/confirmer/${heldId}/envoyer`,
          {},
          { cookie: reader.cookie },
        )
      ).status,
    ).toBeLessThan(500);

    // Two accounts that were contacts keep the phase-3 paths quiet too.
    const friend = await accountWithClaude(
      `${MAIL_CANARY}-friend`,
      `${NAME_CANARY} Ami`,
    );
    await insertContactPair(sender.id, friend.id);
    remember(friend.email);

    // The hourly run, a month on: expiry, erasure, purge and the retention of reports.
    await runEgressMaintenance(env.DB, Date.now() + 31 * DAY);

    const lines = capture.lines;
    const text = capture.text();
    expect(lines.length).toBeGreaterThan(60);

    for (const needle of forbidden) {
      expect(text, `a log line carries ${needle.slice(0, 14)}`).not.toContain(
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
      "invitation_create",
      "invitation_step",
      "invitation_maintenance",
      "tool_outcome",
      "http_request",
    ]) {
      expect(events, `no ${event} line over the journeys`).toContain(event);
    }
    for (const route of [
      "/i/:token",
      "/i/:token/:action",
      "/invitation",
      "/premiers-pas/:id",
      "/partager/:id",
      "/partager/:id/retirer",
    ]) {
      expect(routes, `no line for ${route}`).toContain(route);
    }
  });
});
