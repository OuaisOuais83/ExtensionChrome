// The connector's tool surface (plan 03-04): which tools exist, how they are annotated, and
// that no description or server field carries third-party text. A tool added later must be added
// to EXPECTED_TOOLS on purpose; none may accept, refuse or read a message (RECV-03 is the same
// guarantee in phase 4).
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { mcpRpc } from "./helpers/oauth-flow.ts";
import { accountWithClaude, type ClaudeAccount } from "./helpers/phase3.ts";

// Phase-2 tools (ping, whoami, markdown_image_probe, measure_text) recorded by 03-01, the two
// phase-3 tools, open_message (04-01) and list_inbox (04-03), both added on purpose. Sorted for the
// comparison.
const EXPECTED_TOOLS = [
  "find_contacts",
  "list_inbox",
  "markdown_image_probe",
  "measure_text",
  "open_message",
  "ping",
  "send_message",
  "whoami",
];

interface ListedTool {
  name: string;
  title?: string;
  description?: string;
  annotations?: {
    title?: string;
    readOnlyHint?: unknown;
    destructiveHint?: unknown;
    openWorldHint?: unknown;
  };
}

describe("tool surface", () => {
  let account: ClaudeAccount;
  let tools: ListedTool[];
  const hostileName = "Zorglub Surface Canary";
  const hostileEmail = "zorglub-surface@relay.invalid";

  beforeAll(async () => {
    account = await accountWithClaude("surface", "Surface Owner");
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
    const listed = await mcpRpc(
      account.token,
      { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
      { protocolVersion: "2025-06-18" },
    );
    expect(listed.status).toBe(200);
    tools = (listed.body?.result?.tools ?? []) as ListedTool[];
  });

  it("exposes exactly the allow-listed tools", () => {
    expect(tools.map((tool) => tool.name).sort()).toEqual(EXPECTED_TOOLS);
  });

  it("names every tool with at most 64 lowercase characters", () => {
    for (const tool of tools) {
      expect(tool.name).toMatch(/^[a-z0-9_]{1,64}$/);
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

  // markdown_image_probe is the phase-1 spike diagnostic: it inserts one probe row of its own
  // table (nothing to do with a message) and is annotated as a non-destructive write.
  // open_message records the read (taint) and marks the message read: a write, never destructive.
  // Besides them send_message is the only other write, and the only destructive tool.
  it("lets only send_message, open_message and the spike probe write, and only send_message destroy", () => {
    const writers = tools
      .filter((tool) => tool.annotations?.readOnlyHint === false)
      .map((tool) => tool.name)
      .sort();
    expect(writers).toEqual([
      "markdown_image_probe",
      "open_message",
      "send_message",
    ]);
    const opener = tools.find((tool) => tool.name === "open_message");
    expect(opener?.annotations?.destructiveHint).toBe(false);
    const destructive = tools
      .filter((tool) => tool.annotations?.destructiveHint === true)
      .map((tool) => tool.name);
    expect(destructive).toEqual(["send_message"]);
    for (const tool of tools.filter((entry) => !writers.includes(entry.name))) {
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(true);
    }
  });

  it("offers no tool that accepts, refuses or reads a message", () => {
    for (const tool of tools) {
      expect(tool.name).not.toMatch(/accept|refus|decline|read|get_message/);
    }
  });

  // list_inbox is the metadata listing (04-03): it never returns a title or a text and writes
  // nothing, so it is the one inbox-named tool and it must stay a closed-world read.
  it("keeps list_inbox a read-only, closed-world listing", () => {
    const listing = tools.find((tool) => tool.name === "list_inbox");
    expect(listing?.annotations?.readOnlyHint).toBe(true);
    expect(listing?.annotations?.destructiveHint).toBe(false);
    expect(listing?.annotations?.openWorldHint).toBe(false);
    expect(listing?.description).toContain("Ne renvoie ni titre ni texte");
  });

  it("describes what each tool does, with no third-party text in a description", () => {
    for (const tool of tools) {
      expect(tool.description, tool.name).toBeTruthy();
      const text = JSON.stringify(tool);
      expect(text).not.toContain(hostileName);
      expect(text).not.toContain(hostileEmail);
      expect(text).not.toContain(account.email);
      expect(text).not.toContain(account.id);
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
});
