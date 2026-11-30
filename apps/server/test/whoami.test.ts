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
      `Ce Claude est relié au compte de ${TEST_NAME} (${TEST_EMAIL}) sur Relay.`,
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
      `Ce Claude est relié au compte de Nouveau Nom (${TEST_EMAIL}) sur Relay.`,
    );
  });

  it("uses the e-mail alone when the display name is empty", async () => {
    const session = await connectAndGetToken();
    await env.DB.prepare('UPDATE "user" SET "name" = ?1 WHERE "email" = ?2')
      .bind("", TEST_EMAIL)
      .run();
    const result = await askWho(session.accessToken);
    expect(result.content[0]?.text).toBe(
      `Ce Claude est relié au compte ${TEST_EMAIL} sur Relay.`,
    );
  });

  it("answers an unknown account once the user row is gone", async () => {
    const session = await connectAndGetToken();
    await env.DB.prepare('DELETE FROM "user" WHERE "email" = ?1')
      .bind(TEST_EMAIL)
      .run();
    const result = await askWho(session.accessToken);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toBe(
      "Compte inconnu : reconnectez ce Claude.",
    );
  });
});
