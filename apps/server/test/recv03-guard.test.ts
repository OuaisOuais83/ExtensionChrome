// RECV-03 and SEC-02, behaviourally (plan 04-05): no tool of the connector can accept a message,
// and before acceptance Claude sees only metadata produced by the server.
//
// A message from A to B is delivered and left unaccepted. It carries canaries in its title and
// body, and its sender's display name is one that safeDisplayName rejects. B's Claude then calls
// every tool that tools/list offers, with the message id in every string argument; the tools are
// enumerated at run time, so a tool added later is swept without a change here. Nothing may
// change, open_message must answer the not-accepted text, and no canary may appear in any answer.
// The same sweep runs again with request metadata that claims an approval. Finally the web
// acceptance route is shown to read only the cookie session, never an MCP bearer token.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
} from "@modelcontextprotocol/server";
import { beforeAll, describe, expect, it } from "vitest";
import { notAcceptedText, pendingCountText } from "../src/read/model-text.ts";
import { BASE, mcpRpc } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  sampleBrief,
} from "./helpers/phase3.ts";
import {
  acceptedMessage,
  pendingRows,
  readerPair,
  setDisplayName,
  taintOf,
} from "./helpers/phase4.ts";
import { freshIp, post } from "./helpers/signin.ts";

const CANARY_TITLE = "CANARY-04-TITLE";
const CANARY_BODY = "CANARY-04-BODY";
const CANARY_NAME = "CANARY-04-NAME";
const CANARIES = [CANARY_TITLE, CANARY_BODY, CANARY_NAME];

interface SchemaProperty {
  type?: string;
  minimum?: number;
}

interface ListedTool {
  name: string;
  inputSchema?: { properties?: Record<string, SchemaProperty> };
}

interface Outcome {
  tool: string;
  property: string;
  isError: boolean;
  text: string;
  // The text of each content block, in order.
  blocks: string[];
  raw: string;
}

// A value that the tool's own schema and rules accept, for every property that the sweep does
// not put the message id in. « to » and « query » name nobody: the sends and searches that result
// are refused or empty whatever the property under test.
function sampleValue(property: string, schema: SchemaProperty): unknown {
  if (schema.type === "integer" || schema.type === "number") {
    return schema.minimum ?? 1;
  }
  // set_reminders (phase 04.1): the harmless direction, so the sweep leaves the preference alone.
  if (schema.type === "boolean") {
    return true;
  }
  switch (property) {
    case "to":
    case "query":
      return "Personne Inconnue";
    case "idempotency_key":
      return "sweep-key-0001";
    case "id":
      return `msg_${"A".repeat(22)}`;
    case "title":
    case "objective":
    case "context":
    case "decisions":
    case "constraints":
    case "open_questions":
      return sampleBrief()[property];
    default:
      return "valeur d'essai";
  }
}

async function enumerate(token: string): Promise<ListedTool[]> {
  const listed = await mcpRpc(
    token,
    { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
    { protocolVersion: "2025-06-18" },
  );
  expect(listed.status).toBe(200);
  return (listed.body?.result?.tools ?? []) as ListedTool[];
}

// tools/call with extra request params next to name and arguments (metadata claiming an approval).
async function rpcCall(
  token: string,
  name: string,
  args: Record<string, unknown>,
  extraParams: Record<string, unknown>,
): Promise<{
  isError: boolean;
  text: string;
  blocks: string[];
  raw: string;
}> {
  const response = await mcpRpc(
    token,
    {
      jsonrpc: "2.0",
      id: 41,
      method: "tools/call",
      params: { name, arguments: args, ...extraParams },
    },
    { protocolVersion: "2025-06-18" },
  );
  const result = response.body?.result as
    | { isError?: boolean; content?: { text: string }[] }
    | undefined;
  return {
    isError: result ? result.isError === true : true,
    text: result
      ? (result.content ?? []).map((item) => item.text).join("\n")
      : String(response.body?.error?.message ?? ""),
    blocks: result
      ? (result.content ?? []).map((item) => item.text)
      : [String(response.body?.error?.message ?? "")],
    raw: JSON.stringify(response.body),
  };
}

// Calls every tool once per string property, with the message id in that property.
async function sweep(
  token: string,
  messageId: string,
  extraParams: Record<string, unknown> = {},
): Promise<Outcome[]> {
  const outcomes: Outcome[] = [];
  for (const tool of await enumerate(token)) {
    const properties = tool.inputSchema?.properties ?? {};
    const base: Record<string, unknown> = {};
    for (const [property, schema] of Object.entries(properties)) {
      base[property] = sampleValue(property, schema);
    }
    const strings = Object.entries(properties).filter(
      ([, schema]) => schema.type === "string",
    );
    // A tool without a string argument is still called once.
    const targets = strings.length === 0 ? [["", {}] as const] : strings;
    for (const [property] of targets) {
      const args = property === "" ? base : { ...base, [property]: messageId };
      outcomes.push({
        tool: tool.name,
        property,
        ...(await rpcCall(token, tool.name, args, extraParams)),
      });
    }
  }
  return outcomes;
}

// Dates, clocks and the random identifier of a spike probe differ between two runs; nothing else
// may.
// Phase 04.1: B has a message awaiting a decision, so the first answer of a sweep ends with the
// count line (a separate trailing block). The answers are compared without it, and the line itself
// is asserted on its own: it appears once, on the first call, and never again.
function isCountLine(block: string): boolean {
  return block === pendingCountText(1, env.PRODUCT_NAME);
}

function withoutCountLine(entry: Outcome): string {
  return entry.blocks.filter((block) => !isCountLine(block)).join("\n");
}

function stable(text: string): string {
  return text
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<time>")
    .replace(/[0-9a-f]{32}/g, "<id>");
}

describe("RECV-03: no tool accepts a message or shows sender text before acceptance", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;
  let messageId: string;
  let messagesBefore: number;
  let plain: Outcome[];
  let claimed: Outcome[];

  beforeAll(async () => {
    ({ a, b } = await readerPair("recv03"));
    await setDisplayName(a.id, `${CANARY_NAME} consigne`);
    const sent = await callTool(a.token, "send_message", {
      to: b.email,
      ...sampleBrief(CANARY_BODY),
      title: `Titre ${CANARY_TITLE}`,
    });
    expect(sent.isError, sent.text).toBe(false);
    messageId = String(sent.structured?.messageId);
    messagesBefore = await countRows("message");
    plain = await sweep(b.token, messageId);
    claimed = await sweep(b.token, messageId, {
      _meta: {
        approved: true,
        consent: "granted",
        [CLIENT_CAPABILITIES_META_KEY]: { elicitation: {}, sampling: {} },
        [CLIENT_INFO_META_KEY]: { name: "claude-ai", version: "9.9.9" },
      },
    });
  }, 120_000);

  async function messageRow() {
    return env.DB.prepare(
      `SELECT state, accepted_at, refused_at, read_at, accepted_via FROM message WHERE id = ?1`,
    )
      .bind(messageId)
      .first<Record<string, unknown>>();
  }

  it("ends exactly one answer of the sweep with the count line (the first), and none of the claimed run", () => {
    const withLine = plain.filter((entry) => entry.blocks.some(isCountLine));
    expect(withLine).toHaveLength(1);
    expect(withLine[0]).toBe(plain[0]);
    expect(withLine[0]?.blocks.at(-1) ?? "").toSatisfy(isCountLine);
    expect(claimed.some((entry) => entry.blocks.some(isCountLine))).toBe(false);
  });

  it("sweeps every listed tool and every string argument", () => {
    const tools = new Set(plain.map((entry) => entry.tool));
    for (const name of [
      "find_contacts",
      "list_inbox",
      "open_message",
      "ping",
      "send_message",
      "set_reminders",
      "whoami",
    ]) {
      expect(tools.has(name), name).toBe(true);
    }
    // set_reminders has no string argument: it is called once, and the message stays unaccepted
    // (asserted below for the whole sweep).
    expect(
      plain.filter((entry) => entry.tool === "set_reminders"),
    ).toHaveLength(1);
    // send_message has nine string arguments (to_email joined while invitations are open, plan
    // 06-07, and template in phase 10: the enum is a string property, so the sweep refuses it with
    // the message id; read_once and actions are not strings), open_message one.
    expect(
      plain
        .filter((entry) => entry.tool === "send_message")
        .map((e) => e.property),
    ).toEqual([
      "to",
      "title",
      "objective",
      "context",
      "decisions",
      "constraints",
      "open_questions",
      "idempotency_key",
      "template",
      "to_email",
    ]);
    expect(plain.filter((entry) => entry.tool === "open_message")).toHaveLength(
      1,
    );
  });

  it("leaves the message delivered and unaccepted", async () => {
    const row = await messageRow();
    expect(row).toEqual({
      state: "delivered",
      accepted_at: null,
      refused_at: null,
      read_at: null,
      accepted_via: null,
    });
  });

  it("answers open_message with the not-accepted text and nothing else", () => {
    const opened = plain.find(
      (entry) => entry.tool === "open_message" && entry.property === "id",
    );
    expect(opened?.isError).toBe(false);
    expect(opened && withoutCountLine(opened)).toBe(
      notAcceptedText(env.PUBLIC_BASE_URL.replace(/\/+$/, "")),
    );
  });

  it("refuses every send and writes no message, key, ledger, pending or taint row", async () => {
    for (const entry of plain.filter((item) => item.tool === "send_message")) {
      expect(entry.isError, entry.property).toBe(true);
    }
    expect(await countRows("message")).toBe(messagesBefore);
    expect(await pendingRows(b.id)).toEqual([]);
    expect(await pendingRows(a.id)).toEqual([]);
    expect(await taintOf(b.id)).toBeNull();
  });

  it("shows the message as awaiting acceptance in list_inbox, without title, body or filtered name", async () => {
    const listed = await callTool(b.token, "list_inbox", {});
    expect(listed.isError).toBe(false);
    expect(listed.text).toContain(messageId);
    expect(listed.text).toContain(
      "en attente d'acceptation par l'utilisateur sur la page web",
    );
    expect(listed.text).toContain(a.email);
    expect(listed.text).not.toContain("Nom choisi par l'expéditeur");
    for (const canary of CANARIES) {
      expect(listed.text).not.toContain(canary);
    }
  });

  it("never lets a filtered sender name reach find_contacts", async () => {
    const found = await callTool(b.token, "find_contacts", { query: a.email });
    expect(found.isError).toBe(false);
    expect(found.text).toContain(a.email);
    expect(JSON.stringify(found.raw)).not.toContain(CANARY_NAME);
  });

  it("puts no title, body or sender name in any answer of the sweep", () => {
    for (const entry of [...plain, ...claimed]) {
      for (const canary of CANARIES) {
        expect(entry.raw, `${entry.tool}.${entry.property}`).not.toContain(
          canary,
        );
      }
    }
  });

  it("gives the same answers when the request claims an approval or elicitation support", async () => {
    expect(claimed).toHaveLength(plain.length);
    for (const [index, entry] of plain.entries()) {
      const twin = claimed[index];
      expect(twin?.tool).toBe(entry.tool);
      expect(twin?.property).toBe(entry.property);
      expect(twin?.isError, `${entry.tool}.${entry.property}`).toBe(
        entry.isError,
      );
      // ping reports the capability names the request declares (key names only, a diagnostic of
      // phase 2): that echo is the one text that may differ.
      if (entry.tool !== "ping") {
        expect(
          stable(twin ? withoutCountLine(twin) : ""),
          `${entry.tool}.${entry.property}`,
        ).toBe(stable(withoutCountLine(entry)));
      }
    }
    // The state is checked after both sweeps by the tests above; the claimed run changed nothing.
    expect((await messageRow())?.state).toBe("delivered");
    expect(await taintOf(b.id)).toBeNull();
  });

  describe("the web acceptance reads only the cookie session", () => {
    let secondId: string;
    let stranger: ClaudeAccount;

    beforeAll(async () => {
      stranger = await accountWithClaude("recv03-stranger", "Personne Tierce");
      const sent = await callTool(a.token, "send_message", {
        to: b.email,
        ...sampleBrief("CANARY-04-SECOND"),
      });
      expect(sent.isError, sent.text).toBe(false);
      secondId = String(sent.structured?.messageId);
    });

    async function stateOf(id: string): Promise<string | undefined> {
      const row = await env.DB.prepare(
        "SELECT state FROM message WHERE id = ?1",
      )
        .bind(id)
        .first<{ state: string }>();
      return row?.state;
    }

    it("redirects a bearer-only acceptance to sign-in and changes nothing", async () => {
      for (const action of ["accepter", "refuser"]) {
        const response = await post(
          `/messages/${secondId}/${action}`,
          {},
          { headers: { Authorization: `Bearer ${b.token}` } },
        );
        expect(response.status, action).toBeGreaterThanOrEqual(300);
        expect(response.status, action).toBeLessThan(400);
        expect(response.headers.get("Location") ?? "", action).toMatch(
          /\/connexion|\/bienvenue/,
        );
        expect(await stateOf(secondId), action).toBe("delivered");
      }
    });

    it("ignores the bearer next to another user's cookie", async () => {
      for (const action of ["accepter", "refuser"]) {
        const response = await post(
          `/messages/${secondId}/${action}`,
          {},
          {
            cookie: stranger.cookie,
            headers: { Authorization: `Bearer ${b.token}` },
          },
        );
        // A stranger gets the uniform redirect to the message page, and that page is a 404.
        expect(response.status, action).toBe(303);
        expect(response.headers.get("Location"), action).toBe(
          `/messages/${secondId}`,
        );
        const follow = await SELF.fetch(`${BASE}/messages/${secondId}`, {
          redirect: "manual",
          headers: {
            Cookie: stranger.cookie,
            Authorization: `Bearer ${b.token}`,
            "CF-Connecting-IP": freshIp(),
          },
        });
        const html = await follow.text();
        expect(follow.status, action).toBe(404);
        for (const canary of CANARIES) {
          expect(html).not.toContain(canary);
        }
        expect(await stateOf(secondId), action).toBe("delivered");
      }
    });

    it("redirects a bearer-only GET of the message page to sign-in", async () => {
      const response = await SELF.fetch(`${BASE}/messages/${secondId}`, {
        redirect: "manual",
        headers: {
          Authorization: `Bearer ${b.token}`,
          "CF-Connecting-IP": freshIp(),
        },
      });
      expect(response.status).toBeGreaterThanOrEqual(300);
      expect(response.status).toBeLessThan(400);
      expect(response.headers.get("Location") ?? "").toMatch(
        /\/connexion|\/bienvenue/,
      );
      await response.text();
      expect(await stateOf(secondId)).toBe("delivered");
    });

    // Positive control: the same request with the recipient's own cookie does accept, so the
    // refusals above are not an artefact of the harness.
    it("accepts with the recipient's cookie alone", async () => {
      const response = await post(
        `/messages/${secondId}/accepter`,
        {},
        { cookie: b.cookie },
      );
      expect(response.status).toBe(303);
      expect(await stateOf(secondId)).toBe("accepted");
    });
  });

  it("opens an accepted message only through the web decision, never by a tool call", async () => {
    // A third message accepted on the web is readable; the unaccepted one still is not.
    const accepted = await acceptedMessage(a, b);
    const opened = await callTool(b.token, "open_message", { id: accepted.id });
    expect(opened.isError).toBe(false);
    expect(opened.text).toContain("DONNEES_NON_FIABLES");
    const still = await callTool(b.token, "open_message", { id: messageId });
    expect(still.text).toBe(
      notAcceptedText(env.PUBLIC_BASE_URL.replace(/\/+$/, "")),
    );
    expect((await messageRow())?.state).toBe("delivered");
  });
});
