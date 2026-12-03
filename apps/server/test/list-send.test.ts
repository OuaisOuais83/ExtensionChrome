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
import { prepareListSend } from "../src/core/list-send.ts";
import { getPendingView, holdSend } from "../src/core/policy/egress.ts";
import { LIMITS } from "../src/core/policy/limits.ts";
import {
  type RelayToolContext,
  registerRelayTool,
  relayEgressHoldPolicies,
} from "../src/mcp/register.ts";
import { buildMcpServer } from "../src/mcp/server.ts";
import { SKILL_HOLD_REASON_LINE } from "../src/read/model-text.ts";
import { assertServerAuthoredAnswer } from "./helpers/compromised-model.ts";
import { callInProcess, dbFailingOn } from "./helpers/in-process.ts";
import { mcpRpc } from "./helpers/oauth-flow.ts";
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
import { page } from "./helpers/signin.ts";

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
