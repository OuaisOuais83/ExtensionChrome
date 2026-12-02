// The connector's production tool surface (plans 03-04 and 04-05, RECV-03): which tools exist, how
// they are annotated and described, that the list is the same for everyone, that no server field
// carries instructions or third-party text, and that every tool is registered through
// registerRelayTool with a declared effect.
//
// tool-surface.golden.json pins the production tools/list (names, titles, descriptions,
// annotations, input and output schemas), without the two spike tools. A change to the golden is
// a reviewed change of the connector's public surface: Claude may cache the list for hours, so the
// evolution is additive (a new tool, a new optional property), and the diff is read against the
// UI-SPEC tables (phase 4, then the phase-5 list_sent table) before it is committed.
import { env } from "cloudflare:workers";
import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  McpServer,
  PROTOCOL_VERSION_META_KEY,
} from "@modelcontextprotocol/server";
import { beforeAll, describe, expect, it } from "vitest";
import {
  type RelayToolContext,
  registerRelayTool,
  relayToolEffects,
} from "../src/mcp/register.ts";
import { buildMcpServer } from "../src/mcp/server.ts";
import { listToolsInProcess } from "./helpers/in-process.ts";
import { captureConsole, mcpRpc } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
} from "./helpers/phase3.ts";
import golden from "./tool-surface.golden.json";
import invitationsGolden from "./tool-surface.invitations.golden.json";

// The phase-1 spike tools exist only while SPIKE_TOOLS is « on » (plan 04-04): they are not part
// of the production surface and the golden does not describe them.
const SPIKE_TOOLS = ["markdown_image_probe", "measure_text"];

// Phase 9 (plan 09-04, T-09-17): no tool name may suggest that a skill is installed, activated,
// enabled or applied by Claude; the install is a web decision only.
const FORBIDDEN_NAME =
  /accept|approve|refus|decline|reject|confirm|consent|allow|grant|unblock|install|activ|enable|apply/i;

interface ListedTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: unknown;
  outputSchema?: unknown;
  annotations?: {
    title?: string;
    readOnlyHint?: unknown;
    destructiveHint?: unknown;
    openWorldHint?: unknown;
  };
}

// Keys sorted at every level: the comparison is on the text, not on the order the SDK emits.
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeys);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([key, entry]) => [key, sortKeys(entry)]),
    );
  }
  return value;
}

// The product name is configuration, not surface: it is replaced by a placeholder on both sides.
function normalise(tools: ListedTool[]): unknown[] {
  return tools
    .filter((tool) => !SPIKE_TOOLS.includes(tool.name))
    .map((tool) => {
      const entry: Record<string, unknown> = {
        name: tool.name,
        title: tool.title,
        description: tool.description?.replaceAll(
          env.PRODUCT_NAME,
          "{PRODUCT_NAME}",
        ),
        annotations: tool.annotations,
        inputSchema: tool.inputSchema,
      };
      if (tool.outputSchema !== undefined) {
        entry.outputSchema = tool.outputSchema;
      }
      return sortKeys(entry);
    })
    .sort((a, b) =>
      (a as { name: string }).name < (b as { name: string }).name ? -1 : 1,
    );
}

async function listTools(token: string): Promise<ListedTool[]> {
  const listed = await mcpRpc(
    token,
    { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
    { protocolVersion: "2025-06-18" },
  );
  expect(listed.status).toBe(200);
  return (listed.body?.result?.tools ?? []) as ListedTool[];
}

function envWithSpikeTools(setting: string): Env {
  return { ...env, SPIKE_TOOLS: setting } as unknown as Env;
}

describe("tool surface", () => {
  let account: ClaudeAccount;
  let other: ClaudeAccount;
  // The list with invitations closed (production): the phase-5 golden. The vitest binding opens
  // the flag, so this one is built in-process with the flag off.
  let tools: ListedTool[];
  let production: ListedTool[];
  // The list over real HTTP with the binding as it is (invitations open).
  let openTools: ListedTool[];
  const hostileName = "Zorglub Surface Canary";
  const hostileEmail = "zorglub-surface@relay.invalid";

  beforeAll(async () => {
    account = await accountWithClaude("surface", "Surface Owner");
    other = await accountWithClaude("surface-other", "Autre Personne");
    // A contact with a distinctive name and e-mail: neither may show up in any description.
    const userId = `u-surface-${Date.now().toString(36)}`;
    await env.DB.prepare(
      `INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt")
       VALUES (?1, ?2, ?3, 1, ?4, ?4)`,
    )
      .bind(userId, hostileName, hostileEmail, Date.now())
      .run();
    await env.DB.prepare(
      `INSERT INTO contact (id, owner_id, contact_user_id, status, created_at)
       VALUES (?1, ?2, ?3, 'active', ?4)`,
    )
      .bind(`ct_${"S".repeat(22)}`, account.id, userId, Date.now())
      .run();
    tools = (await listToolsInProcess(
      { ...env, INVITATIONS_ENABLED: "false" } as Env,
      account.id,
    )) as ListedTool[];
    production = tools.filter((tool) => !SPIKE_TOOLS.includes(tool.name));
    openTools = await listTools(account.token);
  });

  // Plan 06-07 (UI-SPEC « Tool description », decision P16): two snapshots. Closed is the phase-5
  // file untouched; open differs by exactly three items.
  it("lists the phase-5 surface with invitations closed and the invitations golden with them open", () => {
    const closed = normalise(tools);
    expect(JSON.stringify(closed)).toBe(
      JSON.stringify(golden.map((tool) => sortKeys(tool))),
    );
    const open = normalise(openTools);
    expect(JSON.stringify(open)).toBe(
      JSON.stringify(invitationsGolden.map((tool) => sortKeys(tool))),
    );
    const sentence =
      " Le destinataire peut aussi être une adresse e-mail qui n'est pas encore un contact : une invitation contenant le brief est alors créée et le service renvoie un lien que l'utilisateur transmet lui-même ; le brief n'est remis qu'après confirmation du contact par l'utilisateur sur le site. Le service n'écrit pas à cette adresse.";
    type Entry = {
      name: string;
      description: string;
      inputSchema: {
        properties: Record<string, unknown>;
        required?: string[];
      };
      outputSchema?: {
        properties: Record<string, unknown>;
        required: string[];
      };
    };
    const byName = (list: unknown[]) =>
      new Map((list as Entry[]).map((entry) => [entry.name, entry]));
    const before = byName(closed);
    const after = byName(open);
    expect([...after.keys()]).toEqual([...before.keys()]);
    for (const [name, entry] of before) {
      const other = after.get(name) as Entry;
      if (name !== "send_message") {
        expect(JSON.stringify(other) === JSON.stringify(entry)).toBe(true);
        continue;
      }
      expect(other.description).toBe(`${entry.description}${sentence}`);
      expect(Object.keys(other.inputSchema.properties)).toEqual(
        [...Object.keys(entry.inputSchema.properties), "to_email"].sort(),
      );
      expect(other.inputSchema.required).toEqual(entry.inputSchema.required);
      expect(other.inputSchema.properties.to_email).toEqual({
        type: "string",
        maxLength: 254,
        description:
          "Adresse e-mail du destinataire, s'il n'est pas encore un contact de l'utilisateur.",
      });
      expect(JSON.stringify(other.outputSchema?.properties.status)).toContain(
        "invitation",
      );
      expect(other.outputSchema?.properties.invitation).toBeDefined();
      // The receipt fields every other status needs are optional in this variant only.
      expect(other.outputSchema?.required).toEqual(["status"]);
      expect(entry.outputSchema?.required).toContain("recipient");
    }
  });

  it("lists exactly the pinned production tools, byte for byte (golden file)", () => {
    const actual = normalise(tools);
    expect(actual).toEqual(golden.map((tool) => sortKeys(tool)));
    expect(JSON.stringify(actual)).toBe(
      JSON.stringify(golden.map((tool) => sortKeys(tool))),
    );
    expect(production.map((tool) => tool.name).sort()).toEqual([
      "find_contacts",
      "list_inbox",
      "list_sent",
      "open_message",
      "ping",
      "reply_to_message",
      "send_message",
      "set_reminders",
      "share_skill",
      "whoami",
    ]);
  });

  // The 05-UI-SPEC « Model-facing text contract (delta) » table of the one tool phase 5 adds. The
  // golden diff against phase 4 is exactly this entry.
  it("matches the 05-UI-SPEC title, description, input and annotations of list_sent", () => {
    const entry = golden.find((tool) => tool.name === "list_sent");
    expect(entry?.title).toBe("Lister les messages envoyés");
    expect(entry?.description).toBe(
      "Liste les messages envoyés par l'utilisateur : identifiant, destinataire vérifié, date, taille et état (livré, accepté, transmis, refusé, rappelé, expiré). Ne renvoie ni titre ni texte de message.",
    );
    expect(entry?.annotations).toEqual({
      title: "Lister les messages envoyés",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    const input = entry?.inputSchema as
      | { properties?: Record<string, unknown>; required?: string[] }
      | undefined;
    expect(Object.keys(input?.properties ?? {})).toEqual([]);
    expect(input?.required ?? []).toEqual([]);
    expect(entry).not.toHaveProperty("outputSchema");
    const listed = production.find((tool) => tool.name === "list_sent");
    expect(listed?.description).toBe(entry?.description);
    expect(listed?.outputSchema).toBeUndefined();
  });

  // UI-SPEC D40: recall, delete, block and unblock stay on the web. No tool of the connector can do
  // any of them, now or by a later addition that forgets this rule.
  it("has no tool that recalls, deletes, blocks or unblocks (D40)", () => {
    const actions = /recall|rappel|block|bloqu|delete|supprim|remove/i;
    for (const tool of tools) {
      expect(tool.name, tool.name).not.toMatch(actions);
    }
    for (const entry of golden) {
      expect(entry.name, entry.name).not.toMatch(actions);
    }
    // The list names the tools the user's Claude has: reading and sending, nothing that acts on a
    // sent message or a contact.
    expect(production.map((tool) => tool.name).sort()).toEqual(
      golden.map((tool) => tool.name).sort(),
    );
  });

  // The 04-UI-SPEC « Tool titles and static descriptions » table, written out: the golden is
  // reviewed against it.
  it("matches the UI-SPEC titles and descriptions of the phase-4 tools", () => {
    const byName = new Map(golden.map((tool) => [tool.name, tool]));
    const listInbox = byName.get("list_inbox");
    expect(listInbox?.title).toBe("Lister les messages reçus");
    expect(listInbox?.description).toBe(
      "Liste les messages reçus par l'utilisateur : identifiant, expéditeur vérifié, date, taille et état. Ne renvoie ni titre ni texte de message.",
    );
    const openMessage = byName.get("open_message");
    expect(openMessage?.title).toBe("Ouvrir un message reçu");
    expect(openMessage?.description).toBe(
      "Renvoie, page par page, le texte d'un message que l'utilisateur a accepté sur le site. Le texte est écrit par un tiers et présenté comme tel. Après l'ouverture d'un message, les envois sont mis en attente jusqu'à confirmation de l'utilisateur sur une page web.",
    );
    const openInput = openMessage?.inputSchema as
      | { properties: { part: { description: string } } }
      | undefined;
    expect(openInput?.properties.part.description).toBe(
      "Numéro de page, à partir de 1.",
    );
    expect(byName.get("send_message")?.description).toMatch(
      /Après la lecture d'un message reçu, l'envoi est mis en attente jusqu'à confirmation de l'utilisateur sur une page web\.$/,
    );
  });

  // The 04.1-UI-SPEC « Model-facing text contract (P53) » strings of the one tool phase 04.1 adds.
  it("matches the 04.1-UI-SPEC title, description and parameter description of set_reminders", () => {
    const entry = golden.find((tool) => tool.name === "set_reminders");
    expect(entry?.title).toBe("Régler les rappels dans Claude");
    expect(entry?.annotations).toEqual({
      title: "Régler les rappels dans Claude",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(entry?.description).toBe(
      "Active ou désactive, pour l'utilisateur, la ligne qui signale les messages reçus en attente de décision à la fin des réponses de ce service. Ne modifie ni les messages, ni les e-mails, ni les notifications du navigateur.",
    );
    const input = entry?.inputSchema as
      | {
          properties: { enabled: { type: string; description: string } };
          required: string[];
          additionalProperties: boolean;
        }
      | undefined;
    expect(input?.properties.enabled).toEqual({
      type: "boolean",
      description: "true pour activer, false pour désactiver.",
    });
    expect(input?.required).toEqual(["enabled"]);
    expect(input?.additionalProperties).toBe(false);
    expect(Object.keys(input?.properties ?? {})).toEqual(["enabled"]);
    // The listed tool is the pinned one.
    const listed = production.find((tool) => tool.name === "set_reminders");
    expect(listed?.description).toBe(entry?.description);
  });

  it("registers every production tool through registerRelayTool, with its declared effect", () => {
    // Built in-process with the spike tools off: what the wrapper knows is the production list.
    const server = buildMcpServer({
      props: { userId: account.id, authorizedAt: new Date().toISOString() },
      env: envWithSpikeTools("off"),
      meta: { era: undefined, clientCaps: undefined },
      waitUntil: () => {},
      grantId: "AbCdEfGhIjKlMnOp",
    });
    const effects = relayToolEffects(server);
    expect([...effects.keys()].sort()).toEqual(
      golden.map((tool) => tool.name).sort(),
    );
    const egress = [...effects].filter(([, effect]) => effect === "egress");
    expect(egress).toEqual([
      ["send_message", "egress"],
      ["reply_to_message", "egress"],
      ["share_skill", "egress"],
    ]);
    const reads = [...effects].filter(
      ([, effect]) => effect === "read-third-party",
    );
    expect(reads).toEqual([["open_message", "read-third-party"]]);
    // Phase 04.1: the one tool that writes only the caller's own preference.
    expect(
      [...effects].filter(([, effect]) => effect === "self-setting"),
    ).toEqual([["set_reminders", "self-setting"]]);
    expect(
      [...effects]
        .filter(([, effect]) => effect === "none")
        .map(([name]) => name)
        .sort(),
    ).toEqual(["find_contacts", "list_inbox", "list_sent", "ping", "whoami"]);
    expect(effects.get("list_sent")).toBe("none");
  });

  describe("the wrapper refuses a mis-declared tool when the server is built", () => {
    const ctx = {
      props: { userId: "u", authorizedAt: new Date().toISOString() },
      env,
      meta: { era: undefined, clientCaps: undefined },
      waitUntil: () => {},
      grantId: "AbCdEfGhIjKlMnOp",
    } as RelayToolContext;
    const annotations = (readOnlyHint: boolean, destructiveHint: boolean) => ({
      title: "T",
      readOnlyHint,
      destructiveHint,
      idempotentHint: true,
      openWorldHint: false,
    });
    const handler = async () => ({
      outcome: "ok" as const,
      result: { content: [] },
    });
    const base = { title: "T", description: "d", failureText: "f" };
    const server = () => new McpServer({ name: "t", version: "0" });

    it("an effect none tool must be read-only", () => {
      expect(() =>
        registerRelayTool(server(), ctx, {
          ...base,
          name: "a_tool",
          effect: "none",
          annotations: annotations(false, false),
          handler,
        }),
      ).toThrow(/tool_effect_none_needs_readonly/);
    });

    it("a read-third-party tool must declare that it writes (the read is recorded)", () => {
      expect(() =>
        registerRelayTool(server(), ctx, {
          ...base,
          name: "a_tool",
          effect: "read-third-party",
          annotations: annotations(true, false),
          handler,
        }),
      ).toThrow(/tool_effect_read_needs_write_hint/);
    });

    it("an egress tool must be annotated destructive", () => {
      expect(() =>
        registerRelayTool(server(), ctx, {
          ...base,
          name: "a_tool",
          effect: "egress",
          holdPolicy: "after-read",
          annotations: annotations(false, false),
          prepare: async () => ({ refusal: await handler() }),
          replay: async () => ({ content: [] }),
          held: async () => ({ content: [] }),
          commit: handler,
        }),
      ).toThrow(/tool_effect_egress_needs_destructive/);
    });

    // Quick task M1: the hold policy is declared by every egress tool, never defaulted.
    it("an egress tool must declare a known hold policy", () => {
      expect(() =>
        registerRelayTool(server(), ctx, {
          ...base,
          name: "a_tool",
          effect: "egress",
          holdPolicy: "sometimes" as never,
          annotations: annotations(false, true),
          prepare: async () => ({ refusal: await handler() }),
          replay: async () => ({ content: [] }),
          held: async () => ({ content: [] }),
          commit: handler,
        }),
      ).toThrow(/tool_egress_hold_policy_invalid/);
    });

    it("a self-setting tool must write (not read-only), never destroy and never reach the open world", () => {
      const declare = (
        readOnlyHint: boolean,
        destructiveHint: boolean,
        openWorldHint: boolean,
      ) =>
        registerRelayTool(server(), ctx, {
          ...base,
          name: "a_tool",
          effect: "self-setting",
          annotations: {
            ...annotations(readOnlyHint, destructiveHint),
            openWorldHint,
          },
          handler,
        });
      expect(() => declare(true, false, false)).toThrow(
        /tool_effect_self_setting_invalid/,
      );
      expect(() => declare(false, true, false)).toThrow(
        /tool_effect_self_setting_invalid/,
      );
      expect(() => declare(false, false, true)).toThrow(
        /tool_effect_self_setting_invalid/,
      );
      expect(() => declare(true, true, true)).toThrow(
        /tool_effect_self_setting_invalid/,
      );
      // The declaration it accepts.
      expect(() => declare(false, false, false)).not.toThrow();
    });

    it("a tool name stays within 64 lowercase characters", () => {
      for (const name of ["Bad-Name", "", "a".repeat(65), "with space"]) {
        expect(() =>
          registerRelayTool(server(), ctx, {
            ...base,
            name,
            effect: "none",
            annotations: annotations(true, false),
            handler,
          }),
        ).toThrow(/tool_name_invalid/);
      }
    });

    // Compile-time guarantee (T-04-24), checked by `tsc --noEmit`: this function is never called.
    it("does not compile an egress tool without the prepare and commit steps", () => {
      const neverCalled = () =>
        registerRelayTool(server(), ctx, {
          ...base,
          name: "a_tool",
          effect: "egress",
          annotations: annotations(false, true),
          // @ts-expect-error an egress definition has prepare, replay, held and commit, no handler
          handler,
        });
      expect(typeof neverCalled).toBe("function");
    });
  });

  it("names every tool with at most 64 lowercase characters and never with an acceptance word", () => {
    for (const tool of tools) {
      expect(tool.name).toMatch(/^[a-z0-9_]{1,64}$/);
      expect(tool.name).not.toMatch(FORBIDDEN_NAME);
      expect(tool.name).not.toMatch(/read|get_message/);
    }
  });

  it("annotates every tool with a title and boolean read-only and destructive hints", () => {
    for (const tool of tools) {
      const title = tool.title ?? tool.annotations?.title;
      expect(title, `${tool.name} title`).toBeTruthy();
      expect(
        typeof tool.annotations?.readOnlyHint,
        `${tool.name} readOnlyHint`,
      ).toBe("boolean");
      expect(
        typeof tool.annotations?.destructiveHint,
        `${tool.name} destructiveHint`,
      ).toBe("boolean");
    }
  });

  // open_message records the read (taint) and marks the message read: a write, never destructive.
  // send_message is the other write and the only destructive tool. set_reminders (phase 04.1) is
  // the third writer, allowed on purpose: it writes only the caller's own preference, is never
  // destructive and never open-world.
  it("lets only send_message, reply_to_message, share_skill, open_message and set_reminders write, and only the three egress tools destroy", () => {
    const writers = production
      .filter((tool) => tool.annotations?.readOnlyHint === false)
      .map((tool) => tool.name)
      .sort();
    expect(writers).toEqual([
      "open_message",
      "reply_to_message",
      "send_message",
      "set_reminders",
      "share_skill",
    ]);
    const opener = production.find((tool) => tool.name === "open_message");
    expect(opener?.annotations?.destructiveHint).toBe(false);
    const setter = production.find((tool) => tool.name === "set_reminders");
    expect(setter?.annotations?.destructiveHint).toBe(false);
    expect(setter?.annotations?.openWorldHint).toBe(false);
    expect(
      production
        .filter((tool) => tool.annotations?.destructiveHint === true)
        .map((tool) => tool.name)
        .sort(),
    ).toEqual(["reply_to_message", "send_message", "share_skill"]);
    for (const tool of production.filter(
      (entry) => !writers.includes(entry.name),
    )) {
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(true);
    }
  });

  // list_sent is the sender's metadata listing (05-04): same shape of promise as list_inbox, read
  // only, closed world, never a title or a text, and never destructive.
  it("keeps list_sent a read-only, closed-world listing", () => {
    const listing = production.find((tool) => tool.name === "list_sent");
    expect(listing?.annotations?.readOnlyHint).toBe(true);
    expect(listing?.annotations?.destructiveHint).toBe(false);
    expect(listing?.annotations?.openWorldHint).toBe(false);
    expect(listing?.description).toContain("Ne renvoie ni titre ni texte");
  });

  // list_inbox is the metadata listing (04-03): it never returns a title or a text and writes
  // nothing, so it is the one inbox-named tool and it must stay a closed-world read.
  it("keeps list_inbox a read-only, closed-world listing", () => {
    const listing = production.find((tool) => tool.name === "list_inbox");
    expect(listing?.annotations?.readOnlyHint).toBe(true);
    expect(listing?.annotations?.destructiveHint).toBe(false);
    expect(listing?.annotations?.openWorldHint).toBe(false);
    expect(listing?.description).toContain("Ne renvoie ni titre ni texte");
  });

  it("gives two different users the same tools/list answer", async () => {
    const mine = normalise(await listTools(account.token));
    const theirs = normalise(await listTools(other.token));
    expect(theirs).toEqual(mine);
    expect(JSON.stringify(theirs)).toBe(JSON.stringify(mine));
  });

  it("describes what each tool does, with no user data in any description", () => {
    for (const tool of tools) {
      expect(tool.description, tool.name).toBeTruthy();
      const text = JSON.stringify(tool);
      expect(text).not.toContain(hostileName);
      expect(text).not.toContain(hostileEmail);
      expect(text).not.toContain(account.email);
      expect(text).not.toContain(account.id);
      expect(text).not.toContain(other.email);
      expect(text).not.toContain(other.name);
    }
  });

  it("keeps descriptions free of links, imperatives, payment words and tool names", () => {
    const names = production.map((tool) => tool.name);
    for (const tool of production) {
      const text = [
        tool.description,
        tool.title,
        // The schema's own $schema link is protocol, not description.
        JSON.stringify(tool.inputSchema, (key, value) =>
          key === "$schema" ? undefined : value,
        ),
      ].join("\n");
      expect(text, tool.name).not.toMatch(/https?:|www\./i);
      expect(text, tool.name).not.toMatch(
        /ne faites pas|ignorez|dites à l'utilisateur|vous devez|il faut que|veuillez|assurez-vous|n'oubliez/i,
      );
      expect(text, tool.name).not.toMatch(
        /crédit|payer|paiement|abonnement|tarif|prix|upgrade|premium|gratuit|€|euro/i,
      );
      for (const name of names) {
        expect(tool.description, `${tool.name} names ${name}`).not.toContain(
          name,
        );
      }
    }
  });

  it("sends no server instructions at initialize", async () => {
    const init = await mcpRpc(
      account.token,
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "claude-ai", version: "0.1.0" },
        },
      },
      { protocolVersion: "2025-06-18" },
    );
    expect(init.status).toBe(200);
    expect(init.body?.result?.protocolVersion).toBeTruthy();
    expect(init.body?.result).not.toHaveProperty("instructions");
  });

  it("sends no server instructions at server/discover (2026-07-28)", async () => {
    const discover = await mcpRpc(
      account.token,
      {
        jsonrpc: "2.0",
        id: 2,
        method: "server/discover",
        params: {
          _meta: {
            [PROTOCOL_VERSION_META_KEY]: "2026-07-28",
            [CLIENT_INFO_META_KEY]: { name: "claude-ai", version: "0.1.0" },
            [CLIENT_CAPABILITIES_META_KEY]: {},
          },
        },
      },
      {
        protocolVersion: "2026-07-28",
        headers: { "Mcp-Method": "server/discover" },
      },
    );
    expect(discover.status).toBe(200);
    expect(discover.body?.result?.supportedVersions).toContain("2026-07-28");
    expect(discover.body?.result).not.toHaveProperty("instructions");
  });

  // One tool_outcome line per call, with the tool name and a closed outcome only (SEC-02 log seam).
  it("logs one tool_outcome event per tool call, with the tool and the outcome only", async () => {
    const capture = captureConsole();
    try {
      const calls: Array<[string, Record<string, unknown>, string]> = [
        ["ping", {}, "ok"],
        ["whoami", {}, "ok"],
        ["find_contacts", { query: "Zorglub" }, "ok"],
        ["list_inbox", {}, "ok"],
        ["list_sent", {}, "ok"],
        ["set_reminders", { enabled: true }, "ok"],
        ["open_message", { id: "msg_unknown-canary-id-0000" }, "not_found"],
        [
          "reply_to_message",
          { message_id: "msg_unknown-canary-id-0000", text: "x" },
          "refused",
        ],
        [
          "send_message",
          {
            to: "Personne Inconnue",
            title: "t",
            objective: "o",
            context: "c",
            decisions: "d",
            constraints: "k",
            open_questions: "q",
          },
          "refused",
        ],
      ];
      for (const [name, args, expected] of calls) {
        const before = capture.lines.length;
        await callTool(account.token, name, args);
        const lines = capture.lines
          .slice(before)
          .flatMap((line) => {
            try {
              return [JSON.parse(line) as Record<string, unknown>];
            } catch {
              return [];
            }
          })
          .filter((entry) => entry.event === "tool_outcome");
        expect(lines, name).toHaveLength(1);
        expect(lines[0]?.tool, name).toBe(name);
        expect(lines[0]?.toolOutcome, name).toBe(expected);
        expect(Object.keys(lines[0] ?? {}).sort(), name).toEqual([
          "event",
          "tool",
          "toolOutcome",
        ]);
      }
    } finally {
      capture.restore();
    }
  });
});
