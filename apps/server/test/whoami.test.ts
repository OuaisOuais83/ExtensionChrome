// whoami resolves the account from D1 at call time: a rename shows up, an empty name changes
// the sentence, a deleted account is reported as unknown.
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import {
  connectAndGetToken,
  mcpRpc,
  TEST_EMAIL,
  TEST_NAME,
} from "./helpers/oauth-flow.ts";

function whoamiBody() {
  return {
    jsonrpc: "2.0",
    id: 7,
    method: "tools/call",
    params: { name: "whoami", arguments: {} },
  };
}

async function askWho(accessToken: string) {
  const response = await mcpRpc(accessToken, whoamiBody(), {
    protocolVersion: "2025-06-18",
  });
  expect(response.status).toBe(200);
  return response.body?.result as {
    isError?: boolean;
    content: { type: string; text: string }[];
    structuredContent?: { name: string; email: string };
  };
}

describe("whoami", () => {
  it("names the account in plain text and returns it as structured content", async () => {
    const session = await connectAndGetToken();
    const result = await askWho(session.accessToken);
    expect(result.isError).toBeFalsy();
    expect(result.content[0]?.text).toBe(
      `Ce Claude est relié au compte de ${TEST_NAME} (${TEST_EMAIL}) sur HopBrief.`,
    );
    expect(result.structuredContent).toEqual({
      name: TEST_NAME,
      email: TEST_EMAIL,
    });
  });

  it("follows a rename made after the connection", async () => {
    const session = await connectAndGetToken();
    await env.DB.prepare('UPDATE "user" SET "name" = ?1 WHERE "email" = ?2')
      .bind("Nouveau Nom", TEST_EMAIL)
      .run();
    const result = await askWho(session.accessToken);
    expect(result.content[0]?.text).toBe(
      `Ce Claude est relié au compte de Nouveau Nom (${TEST_EMAIL}) sur HopBrief.`,
    );
  });

  it("uses the e-mail alone when the display name is empty", async () => {
    const session = await connectAndGetToken();
    await env.DB.prepare('UPDATE "user" SET "name" = ?1 WHERE "email" = ?2')
      .bind("", TEST_EMAIL)
      .run();
    const result = await askWho(session.accessToken);
    expect(result.content[0]?.text).toBe(
      `Ce Claude est relié au compte ${TEST_EMAIL} sur HopBrief.`,
    );
  });

  it("is cut off once the user row is gone: the grant mirror cascades, /mcp answers 401", async () => {
    // Since plan 02-07 every grant has a D1 mirror row that cascades with the user, so a deleted
    // account no longer reaches the tool: the Bearer guard refuses it first. The tool keeps its
    // « Compte inconnu » answer as defence in depth for a read that races a deletion.
    const session = await connectAndGetToken();
    await env.DB.prepare('DELETE FROM "user" WHERE "email" = ?1')
      .bind(TEST_EMAIL)
      .run();
    const response = await mcpRpc(session.accessToken, whoamiBody(), {
      protocolVersion: "2025-06-18",
    });
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toContain("invalid_token");
  });
});
