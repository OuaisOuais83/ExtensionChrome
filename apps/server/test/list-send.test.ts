// Send lists, the sending half (plan 10-09, BRIEF-02 second half, decisions F5, F6, F7, G15-G17): the
// list branch of the egress gate, the held list request and send_to_list (first half of the plan),
// then the confirmation, the fan-out and the result (second half). A list send is ALWAYS held for
// the web confirmation; no answer of the tool carries a member address, a member name or the list
// name.
import { env } from "cloudflare:workers";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { briefDigest, canonicalContent } from "@relay/shared";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { listSendOutcomes, prepareListSend } from "../src/core/list-send.ts";
import { getPendingView, holdSend } from "../src/core/policy/egress.ts";
import { LIMITS, windowStart } from "../src/core/policy/limits.ts";
import { membersDigest } from "../src/core/send-list.ts";
import {
  type RelayToolContext,
  registerRelayTool,
  relayEgressHoldPolicies,
} from "../src/mcp/register.ts";
import { buildMcpServer } from "../src/mcp/server.ts";
import { SKILL_HOLD_REASON_LINE } from "../src/read/model-text.ts";
import { assertServerAuthoredAnswer } from "./helpers/compromised-model.ts";
import { callInProcess, dbFailingOn } from "./helpers/in-process.ts";
import { mcpRpc, signInTestUser } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  callTool,
  countRows,
  sampleBrief,
} from "./helpers/phase3.ts";
import { acceptedMessage, openMessage, pendingRows } from "./helpers/phase4.ts";
import { ringOf } from "./helpers/phase8.ts";
import { installedSkillPair } from "./helpers/phase9.ts";
import {
  heldList,
  listOf,
  plainBrief,
  templatedBrief,
} from "./helpers/phase10.ts";
import { decode, freshEmail, h1Of, page, post } from "./helpers/signin.ts";

const BASE = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
const LIST_NAME = "équipe marketing";
const UNUSABLE = `Aucune liste de ce nom n'est utilisable : rien n'a été envoyé. Les listes se gèrent sur la page ${BASE}/listes.`;

// Léa owns a list of `count` confirmed contacts, each with a connected Claude and a display name.
async function group(prefix: string, count = 3) {
  const lea = await accountWithClaude(`${prefix}-lea`, "Léa Propriétaire");
  const members = [];
  for (let index = 0; index < count; index += 1) {
    members.push(
      await accountWithClaude(`${prefix}-m${index}`, `Membre Numéro${index}`),
    );
  }
  const list = await listOf(lea, members, LIST_NAME);
  return { lea, members, list };
}

function listCall(
  token: string,
  list: string,
  tag: string,
  extra: Record<string, unknown> = {},
) {
  return callTool(token, "send_to_list", {
    list,
    ...sampleBrief(tag),
    ...extra,
  });
}

// The open requests of a user, by row.
function listRows(userId: string) {
  return env.DB.prepare(
    `SELECT id, list_id, recipient_id, recipient_contact_id, invitee_hmac, status, read_once, template, canon_v
       FROM pending_send WHERE user_id = ?1 ORDER BY created_at`,
  )
    .bind(userId)
    .all<{
      id: string;
      list_id: string | null;
      recipient_id: string | null;
      recipient_contact_id: string | null;
      invitee_hmac: string | null;
      status: string;
      read_once: number;
      template: string | null;
      canon_v: number | null;
    }>()
    .then((result) => result.results);
}

// What no answer of the tool may carry: an address, a name chosen by a member, the list name.
function expectNoMemberTrace(
  text: string,
  members: { email: string }[],
  extra: string[] = [],
): void {
  for (const member of members) {
    expect(text).not.toContain(member.email);
  }
  expect(text).not.toContain("Numéro");
  expect(text).not.toContain(LIST_NAME);
  for (const needle of extra) {
    expect(text).not.toContain(needle);
  }
}

describe("from Claude", () => {
  it("holds an untainted list send: nothing leaves, the answer gives the count, the URL and the time only", async () => {
    const { lea, members } = await group("l9-held");
    const answer = await listCall(lea.token, LIST_NAME, "held-1");
    expect(answer.isError).toBe(false);
    expect(answer.structured?.status).toBe("pending");
    expect(answer.structured?.memberCount).toBe(3);
    const url = String(answer.structured?.confirmationUrl);
    expect(url).toMatch(new RegExp(`^${BASE}/confirmer/[0-9a-f]{32}$`));
    const lines = answer.text.split("\n");
    expect(lines[0]).toBe(
      "Envoi à une liste de 3 membres en attente de confirmation. Rien n'est parti.",
    );
    expect(
      lines.some((line) =>
        new RegExp(
          `^Confirmation sur la page ${url} avant \\d{2}:\\d{2} UTC\\.$`,
        ).test(line),
      ),
    ).toBe(true);
    assertServerAuthoredAnswer(answer.text, { base: BASE });
    expectNoMemberTrace(answer.text, members, ["held-1"]);
    expectNoMemberTrace(JSON.stringify(answer.structured), members, ["held-1"]);
    // Nothing left: no message, no ledger row; one request with the list and no recipient.
    expect(await countRows("message", "sender_id = ?1", [lea.id])).toBe(0);
    const rows = await listRows(lea.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      status: "pending",
      recipient_id: null,
      recipient_contact_id: null,
      invitee_hmac: null,
      read_once: 0,
      template: null,
      canon_v: 1,
    });
    expect(rows[0]?.list_id).toMatch(/^ls_[A-Za-z0-9_-]{22}$/);
    expect(await countRows("credit_ledger", "user_id = ?1", [lea.id])).toBe(0);
  });

  it("answers a repeat with the same request and the existing line", async () => {
    const { lea } = await group("l9-repeat");
    const first = await listCall(lea.token, LIST_NAME, "rep-1");
    const again = await listCall(lea.token, LIST_NAME, "rep-1");
    expect(again.structured?.status).toBe("pending");
    expect(again.structured?.confirmationUrl).toBe(
      first.structured?.confirmationUrl,
    );
    expect(again.text).toContain("Une demande identique était déjà ouverte.");
    expect(await listRows(lea.id)).toHaveLength(1);
  });

  it("refuses an unknown list and a list without an eligible member with one sentence that names no list", async () => {
    const { lea, members } = await group("l9-unknown");
    const empty = await listOf(lea, [], "liste vide");
    const unknown = await listCall(lea.token, "liste inconnue", "unk-1");
    const noMember = await listCall(lea.token, "liste vide", "unk-2");
    expect(empty.name).toBe("liste vide");
    // Every member removed the sender: the list has members and none is eligible.
    const ended = await group("l9-ended", 2);
    await env.DB.prepare(
      "UPDATE contact SET status = 'removed' WHERE owner_id IN (?1, ?2) AND contact_user_id = ?3",
    )
      .bind(ended.members[0]?.id, ended.members[1]?.id, ended.lea.id)
      .run();
    const allEnded = await listCall(ended.lea.token, LIST_NAME, "unk-3");
    for (const answer of [unknown, noMember, allEnded]) {
      expect(answer.isError).toBe(true);
      expect(answer.text).toBe(UNUSABLE);
      assertServerAuthoredAnswer(answer.text, { base: BASE });
      expect(answer.structured).toBeUndefined();
      expectNoMemberTrace(answer.text, members, ["liste vide", "unk-"]);
    }
    expect(await listRows(lea.id)).toHaveLength(0);
    expect(await listRows(ended.lea.id)).toHaveLength(0);
    // Another person's list is as unknown as a missing one.
    const stranger = await accountWithClaude("l9-stranger", "Étranger");
    const theirs = await listCall(stranger.token, LIST_NAME, "unk-4");
    expect(theirs.text).toBe(UNUSABLE);
  });

  it("validates the template, read once and the actions like send_message, then holds them", async () => {
    const { lea } = await group("l9-options");
    const noHeading = await listCall(lea.token, LIST_NAME, "opt-1", {
      template: "passation",
    });
    expect(noHeading.isError).toBe(true);
    expect(noHeading.text).toContain("le modèle Passation de dossier attend");
    const both = await listCall(lea.token, LIST_NAME, "opt-2", {
      read_once: true,
      actions: ["Appeler le client"],
    });
    expect(both.isError).toBe(true);
    expect(both.text).toContain(
      "un brief à lecture unique ne peut pas avoir d'actions à suivre.",
    );
    const empty = await listCall(lea.token, LIST_NAME, "opt-3", {
      actions: [""],
    });
    expect(empty.isError).toBe(true);
    expect(empty.text).toContain("l'action 1 est vide.");
    const invalid = await callTool(lea.token, "send_to_list", {
      list: LIST_NAME,
      ...sampleBrief("opt-4"),
      title: "",
    });
    expect(invalid.isError).toBe(true);
    expect(invalid.text).toContain("Brief refusé : le champ");
    for (const refused of [noHeading, both, empty, invalid]) {
      expect(refused.text).not.toContain("opt-");
      expect(refused.text).not.toContain(LIST_NAME);
    }
    expect(await listRows(lea.id)).toHaveLength(0);

    const once = await listCall(lea.token, LIST_NAME, "opt-5", {
      read_once: true,
    });
    expect(once.structured?.status).toBe("pending");
    const templatedBriefValue = templatedBrief("passation", "opt");
    const templated = await callTool(lea.token, "send_to_list", {
      list: LIST_NAME,
      title: templatedBriefValue.title,
      objective: templatedBriefValue.objective,
      context: templatedBriefValue.context,
      decisions: templatedBriefValue.decisions,
      constraints: templatedBriefValue.constraints,
      open_questions: templatedBriefValue.openQuestions,
      template: "passation",
    });
    expect(templated.isError, templated.text).toBe(false);
    const acted = await listCall(lea.token, LIST_NAME, "opt-6", {
      actions: ["Appeler le client", "Envoyer le devis"],
    });
    expect(acted.structured?.status).toBe("pending");
    const rows = await listRows(lea.id);
    expect(
      rows.map((row) => [row.read_once, row.template, row.canon_v]),
    ).toEqual([
      [1, null, 1],
      [0, "passation", 1],
      [0, null, 4],
    ]);
  });

  it("never merges a held request with another that differs only by its options (W1)", async () => {
    const { lea } = await group("l9-w1");
    const plain = await listCall(lea.token, LIST_NAME, "w1-1");
    expect(plain.structured?.status).toBe("pending");
    const once = await listCall(lea.token, LIST_NAME, "w1-1", {
      read_once: true,
    });
    expect(once.isError).toBe(true);
    expect(once.text).toContain("options_differentes");
    const rows = await listRows(lea.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.read_once).toBe(0);
  });

  it("holds the list send under a skill taint too (I2), with the wording of the skill cause", async () => {
    const skill = await installedSkillPair("l9-skill-taint");
    const listed = await listOf(skill.b, [skill.a], LIST_NAME);
    expect(listed.name).toBe(LIST_NAME);
    const held = await listCall(skill.b.token, LIST_NAME, "skill-1");
    expect(held.structured?.status).toBe("pending");
    expect(held.text).toContain(SKILL_HOLD_REASON_LINE);
    expect(held.text).not.toContain("a été lu dans les dernières");
    expect(
      await countRows(
        "message",
        "sender_id = ?1 AND list_send_id IS NOT NULL",
        [skill.b.id],
      ),
    ).toBe(0);
  });

  it("holds after a read of a received message, and the reason is the read window", async () => {
    const { lea, members } = await group("l9-read");
    const source = members[0];
    if (!source) {
      throw new Error("no member");
    }
    const message = await acceptedMessage(source, lea, sampleBrief("lue-2"));
    const read = await openMessage(lea.token, message.id);
    expect(read.isError).toBe(false);
    const held = await listCall(lea.token, LIST_NAME, "read-1");
    expect(held.structured?.status).toBe("pending");
    expect(held.text).toContain("a été lu dans les dernières");
    expectNoMemberTrace(held.text, members, ["read-1"]);
  });

  it("answers taint_failed and holds nothing when the taint cannot be read", async () => {
    const { lea } = await group("l9-failed");
    const failing = {
      ...env,
      DB: dbFailingOn(/read_taint/),
    } as unknown as Env;
    const answer = await callInProcess(failing, lea.id, "send_to_list", {
      list: LIST_NAME,
      ...sampleBrief("fail-1"),
    });
    expect(answer.isError).toBe(true);
    expect(answer.blocks.join("\n")).toBe(
      "L'envoi à la liste a échoué de notre côté : rien n'a été envoyé.",
    );
    expect(await listRows(lea.id)).toHaveLength(0);
  });
});

describe("the held list request (holdSend)", () => {
  it("writes one request with the list and no recipient, dedupes on (user, list, text), takes one held slot", async () => {
    const { lea, list } = await group("l9-hold");
    const prepared = await prepareListSend(
      { db: env.DB, ring: await ringOf(), senderId: lea.id },
      { listName: LIST_NAME, brief: plainBrief("hold-1") },
    );
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }
    expect(prepared.list.listId).toBe(list.id);
    expect(prepared.memberCount).toBe(3);
    const ring = await ringOf();
    const first = await holdSend(env.DB, ring, prepared.list, null, Date.now());
    expect(first.kind).toBe("held");
    const again = await holdSend(env.DB, ring, prepared.list, null, Date.now());
    expect(again).toMatchObject({ kind: "held", existing: true });
    if (first.kind !== "held" || again.kind !== "held") {
      return;
    }
    expect(again.pendingId).toBe(first.pendingId);
    expect(await pendingRows(lea.id)).toHaveLength(1);
    const view = await getPendingView(
      env.DB,
      ring,
      first.pendingId,
      lea.id,
      Date.now(),
    );
    expect(view.kind).toBe("list");
    if (view.kind !== "list") {
      return;
    }
    expect(view.listId).toBe(list.id);
    expect(view.listName).toBe(LIST_NAME);
    expect(view.options).toEqual({ readOnce: false, template: null });
    expect(view.sha256).toBe(prepared.list.digest.sha256);
    expect(canonicalContent(view.content)).toBe(prepared.list.canonical);
    expect((await briefDigest(prepared.list.canonical)).sha256).toBe(
      view.sha256,
    );
    // The held-request caps of quick task M1 apply: the open cap is shared with every request.
    expect(LIMITS.openPendings).toBe(3);
  });

  it("lists the open request with the member count and no list name", async () => {
    const { lea } = await group("l9-open", 2);
    await heldList(lea, LIST_NAME, plainBrief("open-1"));
    const { listOpenPendings } = await import("../src/core/policy/egress.ts");
    const rows = await listOpenPendings(env.DB, lea.id, Date.now(), null);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "list",
      recipientEmail: null,
      memberCount: 2,
    });
    expect(JSON.stringify(rows)).not.toContain(LIST_NAME);
  });
});

// A tool that returns a list from prepare, to prove what the wrapper does with it.
async function callTestTool(
  holdPolicy: "after-read" | "always",
  withHeld: boolean,
  userId: string,
) {
  const ctx = {
    props: { userId, authorizedAt: new Date().toISOString() },
    env,
    meta: { era: undefined, clientCaps: undefined },
    waitUntil: () => {},
    grantId: `AbCdEfGhIjKl${Math.random().toString(36).slice(2, 6)}`,
  } as RelayToolContext;
  const ring = await ringOf();
  const handler = createMcpHandler(() => {
    const server = new McpServer({ name: "t", version: "0" });
    registerRelayTool(server, ctx, {
      name: "a_list_tool",
      title: "T",
      description: "d",
      failureText: "Échec fixe.",
      inputSchema: z.object({ list: z.string() }),
      annotations: {
        title: "T",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
      effect: "egress",
      holdPolicy,
      prepare: async () => {
        const prepared = await prepareListSend(
          { db: env.DB, ring, senderId: userId },
          { listName: LIST_NAME, brief: plainBrief("test-tool") },
        );
        if (!prepared.ok) {
          throw new Error("test list unusable");
        }
        return {
          list: {
            list: prepared.list,
            ring,
            memberCount: prepared.memberCount,
          },
        };
      },
      replay: async () => ({ content: [] }),
      held: async () => ({ content: [] }),
      ...(withHeld
        ? {
            heldList: async () => ({
              content: [{ type: "text" as const, text: "tenue" }],
            }),
          }
        : {}),
      commit: async () => ({
        outcome: "ok" as const,
        result: { content: [{ type: "text" as const, text: "parti" }] },
      }),
    });
    return server;
  });
  const response = await handler.fetch(
    new Request("http://localhost:8787/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2025-06-18",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "a_list_tool", arguments: { list: "x" } },
      }),
    }),
  );
  const text = await response.text();
  return text;
}

describe("register.ts: the list branch of the gate", () => {
  it("answers the failure text for a tool that returns a list without heldList or with a holdPolicy other than always", async () => {
    const { lea } = await group("l9-reg");
    const wrongPolicy = await callTestTool("after-read", true, lea.id);
    const noHeldList = await callTestTool("always", false, lea.id);
    for (const answer of [wrongPolicy, noHeldList]) {
      expect(answer).toContain("Échec fixe.");
      expect(answer).not.toContain("tenue");
      expect(answer).not.toContain("parti");
    }
    expect(await listRows(lea.id)).toHaveLength(0);
  });

  it("holds a list through heldList for a tool declared always, and never commits it", async () => {
    const { lea } = await group("l9-reg-ok");
    const answer = await callTestTool("always", true, lea.id);
    expect(answer).toContain("tenue");
    expect(answer).not.toContain("parti");
    expect(await listRows(lea.id)).toHaveLength(1);
  });
});

describe("tools/list and the hold-policy map", () => {
  it("lists send_to_list with the annotations and the inputs of the UI-SPEC, and no recipient input", async () => {
    const owner = await accountWithClaude("l9-surface", "Surface");
    const listed = await mcpRpc(
      owner.token,
      { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
      { protocolVersion: "2025-06-18" },
    );
    const tools = (listed.body?.result?.tools ?? []) as {
      name: string;
      title?: string;
      annotations?: Record<string, unknown>;
      inputSchema?: {
        properties?: Record<string, unknown>;
        required?: string[];
      };
    }[];
    const entry = tools.find((tool) => tool.name === "send_to_list");
    expect(entry?.title).toBe("Envoyer un brief à une liste");
    expect(entry?.annotations).toEqual({
      title: "Envoyer un brief à une liste",
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: true,
    });
    expect(Object.keys(entry?.inputSchema?.properties ?? {}).sort()).toEqual([
      "actions",
      "constraints",
      "context",
      "decisions",
      "list",
      "objective",
      "open_questions",
      "read_once",
      "template",
      "title",
    ]);
    expect(entry?.inputSchema?.required).toEqual([
      "list",
      "title",
      "objective",
      "context",
      "decisions",
      "constraints",
      "open_questions",
    ]);
  });

  it("declares send_to_list always in the hold-policy map", () => {
    const server = buildMcpServer({
      props: { userId: "u", authorizedAt: new Date().toISOString() },
      env,
      meta: { era: undefined, clientCaps: undefined },
      waitUntil: () => {},
      grantId: "AbCdEfGhIjKlMnOp",
    });
    expect(relayEgressHoldPolicies(server).get("send_to_list")).toBe("always");
  });
});

describe("the pending list page", () => {
  it("shows « Liste (3 membres) » with the tag « Liste » and no address or name of a member", async () => {
    const { lea, members } = await group("l9-pagelist");
    await heldList(lea, LIST_NAME, plainBrief("page-1"));
    const shown = await page("/envois-en-attente", lea.cookie);
    expect(shown.response.status).toBe(200);
    expect(shown.text).toContain("Liste (3 membres)");
    expect(shown.text).toContain("Liste");
    expect(shown.text).toContain("À confirmer");
    for (const member of members) {
      expect(shown.text).not.toContain(member.email);
    }
    expect(shown.text).not.toContain(LIST_NAME);
    expect(shown.text).not.toContain("Adresse non affichable");
  });
});

// ---------------------------------------------------------------------------------------------
// The second half of the plan: the list confirmation, the fan-out and the result.
// ---------------------------------------------------------------------------------------------

// A signed-in account without a connected Claude: enough to be a member of a list.
async function lightUser(prefix: string, name: string) {
  const email = freshEmail(prefix);
  const cookie = await signInTestUser(email, name);
  const row = await env.DB.prepare('SELECT "id" FROM "user" WHERE "email" = ?1')
    .bind(email)
    .first<{ id: string }>();
  return { id: String(row?.id), email, name, cookie };
}

// Léa with a held list send of three members, ready for the page.
async function heldGroup(prefix: string, tag: string, count = 3) {
  const world = await group(prefix, count);
  const held = await heldList(world.lea, LIST_NAME, plainBrief(tag));
  return { ...world, pendingId: held.pendingId };
}

function confirmPath(pendingId: string): string {
  return `/confirmer/${pendingId}`;
}

// The digest field of the page, as the browser would post it.
function digestOf(html: string): string {
  return /name="members"[^>]*value="([0-9a-f]{64})"/.exec(html)?.[1] ?? "";
}

function sendList(pendingId: string, cookie: string, members: string) {
  return post(`${confirmPath(pendingId)}/envoyer`, { members }, { cookie });
}

function messagesOfSend(pendingId: string) {
  return env.DB.prepare(
    `SELECT id, recipient_id, sender_id, list_send_id, state FROM message WHERE list_send_id = ?1 ORDER BY recipient_id`,
  )
    .bind(pendingId)
    .all<{
      id: string;
      recipient_id: string;
      sender_id: string;
      list_send_id: string;
      state: string;
    }>()
    .then((result) => result.results);
}

describe("confirm", () => {
  it("shows the verified address of each member, the count, the option notices and no copy button", async () => {
    const { lea, members, pendingId } = await heldGroup("l9-c1", "confirm-1");
    const shown = await page(confirmPath(pendingId), lea.cookie);
    expect(shown.response.status).toBe(200);
    expect(h1Of(shown.html)).toBe("Confirmer l'envoi à la liste ?");
    for (const member of members) {
      expect(shown.text).toContain(member.email);
    }
    expect(shown.text).toContain("Membres qui le recevront");
    expect(shown.text).toContain(LIST_NAME);
    expect(shown.text).toContain(
      "Chaque membre reçoit son propre message et ne voit pas les autres.",
    );
    // The count of the button is the number of items of the list (D168).
    expect(shown.text).toContain("Envoyer à 3 personnes");
    const items =
      /<ul class="member-list[^>]*>(.*?)<\/ul>|<ul[^>]*data-members[^>]*>(.*?)<\/ul>/s.exec(
        shown.html,
      );
    const listHtml = items?.[1] ?? items?.[2] ?? "";
    expect((listHtml.match(/<li/g) ?? []).length).toBe(3);
    expect(shown.text).toContain("Annuler l'envoi");
    expect(shown.text).toContain("3 messages partent, un par membre");
    expect(shown.html).not.toContain("data-copy");
    expect(shown.text).not.toContain("Copier");
    expect(digestOf(shown.html)).toBe(
      await membersDigest(members.map((member) => member.id)),
    );
    // The notices of the options: read once is announced before the send.
    const once = await heldList(lea, LIST_NAME, plainBrief("confirm-1b"), {
      options: { readOnce: true },
    });
    const onceShown = await page(confirmPath(once.pendingId), lea.cookie);
    expect(onceShown.text).toContain("Lecture unique.");
  });

  it("sends one message per member on confirmation, counted in the limits, and the result page lists each member", async () => {
    const { lea, members, pendingId } = await heldGroup("l9-c2", "confirm-2");
    const shown = await page(confirmPath(pendingId), lea.cookie);
    const answer = await sendList(pendingId, lea.cookie, digestOf(shown.html));
    expect(answer.status).toBe(200);
    const html = await answer.text();
    expect(h1Of(html)).toBe("Envoi à la liste terminé");
    for (const member of members) {
      expect(decode(html)).toContain(`${member.email} : envoyé`);
    }
    expect(decode(html)).toContain("Voir vos envois");
    const rows = await messagesOfSend(pendingId);
    expect(rows).toHaveLength(3);
    expect(rows.map((row) => row.recipient_id).sort()).toEqual(
      members.map((member) => member.id).sort(),
    );
    expect(new Set(rows.map((row) => row.id)).size).toBe(3);
    for (const row of rows) {
      expect(row.sender_id).toBe(lea.id);
      expect(row.list_send_id).toBe(pendingId);
      expect(row.state).toBe("delivered");
      expect(await countRows("credit_ledger", "ref_id = ?1", [row.id])).toBe(1);
      expect(
        await countRows(
          "notification",
          "kind = 'message_received' AND ref_id = ?1",
          [row.id],
        ),
      ).toBe(1);
    }
    const stored = await env.DB.prepare(
      "SELECT status, ciphertext, wrap, sent_count, not_sent_count FROM pending_send WHERE id = ?1",
    )
      .bind(pendingId)
      .first();
    expect(stored).toEqual({
      status: "confirmed",
      ciphertext: null,
      wrap: null,
      sent_count: 3,
      not_sent_count: 0,
    });
    // The result outlives the click: reloading the page shows the same members.
    const again = await page(confirmPath(pendingId), lea.cookie);
    expect(again.response.status).toBe(200);
    expect(h1Of(again.html)).toBe("Envoi à la liste terminé");
    for (const member of members) {
      expect(again.text).toContain(`${member.email} : envoyé`);
    }
    expect(
      (await listSendOutcomes(env.DB, pendingId, lea.id))
        .map((row) => row.email)
        .sort(),
    ).toEqual(members.map((member) => member.email).sort());
  });

  it("says « déjà envoyé » for a member who already has the very same message, and counts what was not sent (W4)", async () => {
    const { lea, members, pendingId } = await heldGroup("l9-c3", "confirm-3");
    const first = await page(confirmPath(pendingId), lea.cookie);
    expect(
      (await sendList(pendingId, lea.cookie, digestOf(first.html))).status,
    ).toBe(200);
    // The same text to the same list, the same day: every member already has it.
    const second = await heldList(lea, LIST_NAME, plainBrief("confirm-3"));
    const shown = await page(confirmPath(second.pendingId), lea.cookie);
    const answer = await sendList(
      second.pendingId,
      lea.cookie,
      digestOf(shown.html),
    );
    expect(answer.status).toBe(200);
    const text = decode(await answer.text());
    for (const member of members) {
      expect(text).toContain(`${member.email} : déjà envoyé`);
    }
    expect(await messagesOfSend(second.pendingId)).toHaveLength(0);
    expect(await countRows("message", "sender_id = ?1", [lea.id])).toBe(3);
    const stored = await env.DB.prepare(
      "SELECT sent_count, not_sent_count FROM pending_send WHERE id = ?1",
    )
      .bind(second.pendingId)
      .first();
    expect(stored).toEqual({ sent_count: 0, not_sent_count: 3 });
    // Reloaded: no member is listed, the count of those who received nothing is stated, with the limit.
    const reloaded = await page(confirmPath(second.pendingId), lea.cookie);
    expect(reloaded.text).toContain(
      "3 membres de cette liste n'ont rien reçu de cet envoi",
    );
    expect(reloaded.text).toContain("Après rechargement");
  });
});

describe("changed", () => {
  it("answers 409, re-renders the page with the new members and sends nothing when a member was added after the page", async () => {
    const { lea, members, pendingId } = await heldGroup("l9-ch", "changed-1");
    const shown = await page(confirmPath(pendingId), lea.cookie);
    const stale = digestOf(shown.html);
    const fourth = await accountWithClaude("l9-ch-4", "Quatrième");
    const pair = await env.DB.prepare(
      "SELECT id FROM contact WHERE owner_id = ?1 AND contact_user_id = ?2",
    )
      .bind(lea.id, fourth.id)
      .first<{ id: string }>();
    expect(pair).toBeNull();
    const created = await listOf(lea, [fourth], "autre liste");
    await env.DB.prepare(
      "INSERT INTO send_list_member (list_id, contact_id, added_at) SELECT l.id, ?2, 1 FROM send_list l WHERE l.owner_id = ?1 AND l.name = ?3",
    )
      .bind(lea.id, created.contactIds[fourth.id], LIST_NAME)
      .run();
    const answer = await sendList(pendingId, lea.cookie, stale);
    expect(answer.status).toBe(409);
    const html = await answer.text();
    expect(decode(html)).toContain(
      "La liste a changé depuis l'affichage de cette page.",
    );
    expect(decode(html)).toContain(fourth.email);
    for (const member of members) {
      expect(decode(html)).toContain(member.email);
    }
    expect(decode(html)).toContain("Envoyer à 4 personnes");
    expect(await messagesOfSend(pendingId)).toHaveLength(0);
    const row = await env.DB.prepare(
      "SELECT status FROM pending_send WHERE id = ?1",
    )
      .bind(pendingId)
      .first<{ status: string }>();
    expect(row?.status).toBe("pending");
    // With the digest of the new page the send goes through to four people.
    const fresh = await sendList(pendingId, lea.cookie, digestOf(html));
    expect(fresh.status).toBe(200);
    expect(await messagesOfSend(pendingId)).toHaveLength(4);
  });
});

describe("ended", () => {
  it("receives nothing when a member blocked the sender between the page and the click (409), then two people get it", async () => {
    const { lea, members, pendingId } = await heldGroup("l9-end", "ended-1");
    const carla = members[2];
    if (!carla) {
      throw new Error("no third member");
    }
    const shown = await page(confirmPath(pendingId), lea.cookie);
    await env.DB.prepare(
      "UPDATE contact SET status = 'blocked' WHERE owner_id = ?1 AND contact_user_id = ?2",
    )
      .bind(carla.id, lea.id)
      .run();
    const refused = await sendList(pendingId, lea.cookie, digestOf(shown.html));
    expect(refused.status).toBe(409);
    expect(await messagesOfSend(pendingId)).toHaveLength(0);
    const fresh = await page(confirmPath(pendingId), lea.cookie);
    expect(fresh.text).not.toContain(carla.email);
    expect(fresh.text).toContain(
      "1 membre de cette liste ne recevra rien (contact terminé ou bloqué).",
    );
    expect(fresh.text).toContain("Envoyer à 2 personnes");
    const sent = await sendList(pendingId, lea.cookie, digestOf(fresh.html));
    expect(sent.status).toBe(200);
    const rows = await messagesOfSend(pendingId);
    expect(rows.map((row) => row.recipient_id).sort()).toEqual(
      [members[0]?.id, members[1]?.id].sort(),
    );
    expect(await countRows("message", "recipient_id = ?1", [carla.id])).toBe(0);
  });

  it("refuses at the confirmation, nothing sent, a list that was deleted behind an open request, and a list with no eligible member", async () => {
    const gone = await heldGroup("l9-gone", "gone-1");
    const shown = await page(confirmPath(gone.pendingId), gone.lea.cookie);
    await env.DB.prepare("DELETE FROM send_list WHERE id = ?1")
      .bind(gone.list.id)
      .run();
    const refused = await sendList(
      gone.pendingId,
      gone.lea.cookie,
      digestOf(shown.html),
    );
    expect(refused.status).toBe(409);
    expect(await countRows("message", "sender_id = ?1", [gone.lea.id])).toBe(0);
    const row = await env.DB.prepare(
      "SELECT status FROM pending_send WHERE id = ?1",
    )
      .bind(gone.pendingId)
      .first<{ status: string }>();
    expect(row?.status).toBe("refused");

    const empty = await heldGroup("l9-empty", "empty-1", 2);
    const emptyShown = await page(
      confirmPath(empty.pendingId),
      empty.lea.cookie,
    );
    await env.DB.prepare(
      "UPDATE contact SET status = 'removed' WHERE owner_id = ?1",
    )
      .bind(empty.lea.id)
      .run();
    const none = await sendList(
      empty.pendingId,
      empty.lea.cookie,
      digestOf(emptyShown.html),
    );
    expect(none.status).toBe(409);
    expect(await countRows("message", "sender_id = ?1", [empty.lea.id])).toBe(
      0,
    );
  });
});

describe("capacity", () => {
  it("refuses the whole send with the cap sentence when the hour cannot admit every member, the request staying open", async () => {
    const { lea, pendingId } = await heldGroup("l9-cap", "cap-1");
    const now = Date.now();
    await env.DB.prepare(
      "INSERT INTO rate_bucket (key, window_start, count) VALUES (?1, ?2, 9)",
    )
      .bind(`u:${lea.id}:send:hour`, windowStart(now, "hour"))
      .run();
    const shown = await page(confirmPath(pendingId), lea.cookie);
    const answer = await sendList(pendingId, lea.cookie, digestOf(shown.html));
    expect(answer.status).toBe(409);
    const text = decode(await answer.text());
    expect(text).toContain(
      "Vos limites d'envoi ne permettent pas d'envoyer à 3 personnes maintenant.",
    );
    expect(text).toContain(
      `Votre compte a atteint sa limite de ${LIMITS.sendsPerHour} envois par heure.`,
    );
    expect(text).toContain("Rien n'est parti.");
    expect(await messagesOfSend(pendingId)).toHaveLength(0);
    const row = await env.DB.prepare(
      "SELECT status FROM pending_send WHERE id = ?1",
    )
      .bind(pendingId)
      .first<{ status: string }>();
    expect(row?.status).toBe("pending");
  });

  it("never exceeds the caps when two list sends race: each member is sent or « non envoyé (limite d'envoi) »", async () => {
    const lea = await lightUser("l9-race-lea", "Léa Course");
    const members = [];
    for (let index = 0; index < 6; index += 1) {
      members.push(await lightUser(`l9-race-${index}`, `Course ${index}`));
    }
    const one = await listOf(lea, members, "liste un");
    const two = await listOf(lea, members, "liste deux");
    const a = await heldList(lea, one.name, plainBrief("race-a"));
    const b = await heldList(lea, two.name, plainBrief("race-b"));
    const shownA = await page(confirmPath(a.pendingId), lea.cookie);
    const shownB = await page(confirmPath(b.pendingId), lea.cookie);
    const [answerA, answerB] = await Promise.all([
      sendList(a.pendingId, lea.cookie, digestOf(shownA.html)),
      sendList(b.pendingId, lea.cookie, digestOf(shownB.html)),
    ]);
    let sent = 0;
    for (const answer of [answerA, answerB]) {
      const html = await answer.text();
      if (answer.status === 409) {
        expect(decode(html)).toContain("Rien n'est parti.");
        continue;
      }
      expect(answer.status).toBe(200);
      const text = decode(html);
      sent += (text.match(/ : envoyé/g) ?? []).length;
      for (const line of text.match(/[^\s]+@[^\s]+ : [^<\n]+/g) ?? []) {
        expect(line).toMatch(/ : (envoyé|non envoyé \(limite d'envoi\))$/);
      }
    }
    expect(sent).toBeLessThanOrEqual(LIMITS.sendsPerHour);
    expect(await countRows("message", "sender_id = ?1", [lea.id])).toBe(sent);
    expect(await countRows("credit_ledger", "user_id = ?1", [lea.id])).toBe(
      sent,
    );
  });
});

describe("double submit", () => {
  it("sends once: one request claims, the other renders the decided result, each member has exactly one message", async () => {
    const { lea, members, pendingId } = await heldGroup("l9-dbl", "double-1");
    const shown = await page(confirmPath(pendingId), lea.cookie);
    const digest = digestOf(shown.html);
    const [one, two] = await Promise.all([
      sendList(pendingId, lea.cookie, digest),
      sendList(pendingId, lea.cookie, digest),
    ]);
    for (const answer of [one, two]) {
      expect([200, 303]).toContain(answer.status);
    }
    expect([one.status, two.status]).toContain(200);
    const rows = await messagesOfSend(pendingId);
    expect(rows).toHaveLength(3);
    for (const member of members) {
      expect(
        await countRows("message", "recipient_id = ?1 AND sender_id = ?2", [
          member.id,
          lea.id,
        ]),
      ).toBe(1);
    }
    expect(await countRows("credit_ledger", "user_id = ?1", [lea.id])).toBe(3);
  });
});

describe("privacy toward the members", () => {
  it("shows a member nothing about the list or the other members, on the web and in the answers of Claude", async () => {
    const { lea, members, pendingId } = await heldGroup("l9-priv", "privacy-1");
    const shown = await page(confirmPath(pendingId), lea.cookie);
    expect(
      (await sendList(pendingId, lea.cookie, digestOf(shown.html))).status,
    ).toBe(200);
    for (const member of members) {
      const mine = (await messagesOfSend(pendingId)).find(
        (row) => row.recipient_id === member.id,
      );
      expect(mine).toBeDefined();
      const others = members.filter((other) => other.id !== member.id);
      const decision = await page(`/messages/${mine?.id}`, member.cookie);
      expect(decision.response.status).toBe(200);
      const inbox = await callTool(member.token, "list_inbox", {});
      expect(inbox.text).toContain(String(mine?.id));
      const accepted = await post(
        `/messages/${mine?.id}/accepter`,
        {},
        { cookie: member.cookie },
      );
      expect(accepted.status).toBe(303);
      const reading = await page(`/messages/${mine?.id}`, member.cookie);
      const opened = await openMessage(member.token, String(mine?.id));
      for (const surface of [
        decision.html,
        reading.html,
        inbox.text,
        opened.text,
      ]) {
        expect(surface).not.toContain(LIST_NAME);
        expect(surface).not.toContain(pendingId);
        for (const other of others) {
          expect(surface).not.toContain(other.email);
        }
      }
      // The recipient's side of the row says nothing of the list: only the sender's pages do.
      expect(opened.text).not.toContain("liste");
    }
  });
});

describe("the sender's marks", () => {
  it("tags the messages sent through a list « Liste » on /envois and says it in list_sent, without the list name", async () => {
    const { lea, members, pendingId } = await heldGroup("l9-mark", "mark-1");
    const shown = await page(confirmPath(pendingId), lea.cookie);
    await sendList(pendingId, lea.cookie, digestOf(shown.html));
    const listed = await page("/envois", lea.cookie);
    expect(listed.response.status).toBe(200);
    expect(listed.text).toContain("Liste");
    expect(listed.html).toMatch(
      /class="tag[^"]*"[^>]*>(?:<[^>]+>)*\s*Liste\s*</,
    );
    expect(listed.text).not.toContain(LIST_NAME);
    const sentCall = await callTool(lea.token, "list_sent", {});
    expect(sentCall.text.split("Envoyé via une liste.").length - 1).toBe(3);
    expect(sentCall.text).not.toContain(LIST_NAME);
    assertServerAuthoredAnswer(sentCall.text, { base: BASE });
    const mine = (await messagesOfSend(pendingId))[0];
    const detail = await page(`/envois/${mine?.id}`, lea.cookie);
    expect(detail.text).toContain("Envoyé via une liste");
    expect(detail.text).not.toContain(LIST_NAME);
    const plainMessage = await callTool(lea.token, "send_message", {
      to: members[0]?.email,
      ...sampleBrief("plain-send"),
    });
    expect(plainMessage.isError).toBe(false);
    const after = await callTool(lea.token, "list_sent", {});
    expect(after.text.split("Envoyé via une liste.").length - 1).toBe(3);
  });
});
