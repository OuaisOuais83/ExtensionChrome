// Wave 0 of phase 11 (plan 11-01): a typed, running proof that every seam phase 11 builds on
// exists under the name recorded in the « Interface reconciliation » table of 11-01-SUMMARY.md
// (11-CONTEXT.md G30). It documents, it does not drive: nothing here asserts a phase-11
// behaviour, and nothing pins what a later plan of the phase adds (the kind field, the new pages,
// the new copy), so those plans only extend it. The one deliberate pin is the status of a grant
// that carries no scope today, which 11-02 changes (G4): this file is the record of « before ».
// No `any`.

import { env, SELF } from "cloudflare:test";
import type { ConsentDescription } from "@cloudflare/workers-oauth-provider";
import { describe, expect, it } from "vitest";
import {
  AccountPropsSchema,
  GrantMetadataSchema,
  grantMetadataFor,
} from "../src/auth/account.ts";
import { holdSend, readTaint } from "../src/core/policy/egress.ts";
import { mcpApiHandler } from "../src/mcp/handler.ts";
import { buildMcpServer, type RequestMeta } from "../src/mcp/server.ts";
import { UNKNOWN_ACCOUNT_TEXT } from "../src/read/model-text.ts";
import { staticAssets } from "../src/static-assets.ts";
import { NAV_ITEMS } from "../src/ui/page.tsx";
import { CONNECTOR_TOOL_NAMES } from "./helpers/compromised-model.ts";
import { SPIKE_TOOLS } from "./helpers/golden.ts";
import {
  BASE,
  connectAndGetToken,
  exchangeCode,
  getJson,
  mcpRpc,
  pkcePair,
  registerClient,
  startAuthorize,
  submitConsent,
} from "./helpers/oauth-flow.ts";
import { accountWithClaude, callTool, sampleBrief } from "./helpers/phase3.ts";
import {
  acceptedMessage,
  openMessage,
  readerPair,
  taintOf,
} from "./helpers/phase4.ts";
import { decode } from "./helpers/signin.ts";

const CHATGPT_CALLBACK =
  "https://chatgpt.com/connector_platform_oauth_redirect";
const MISTRAL_CALLBACK = "https://chat.mistral.ai/oauth/callback";

function stateOf(): string {
  return `state-p11-${crypto.randomUUID().slice(0, 12)}`;
}

describe("seams of phase 11 (11-CONTEXT G30)", () => {
  it("the authorization server announces RFC 9207, CIMD, DCR, S256 only and both scopes", async () => {
    const response = await getJson("/.well-known/oauth-authorization-server");
    expect(response.status).toBe(200);
    const meta = response.json;
    expect(meta.authorization_response_iss_parameter_supported).toBe(true);
    expect(meta.client_id_metadata_document_supported).toBe(true);
    expect(meta.registration_endpoint).toBe(`${BASE}/register`);
    expect(meta.code_challenge_methods_supported).toEqual(["S256"]);
    expect(meta.scopes_supported).toContain("mcp:tools");
    expect(meta.scopes_supported).toContain("offline_access");
  });

  it("a DCR client with a chatgpt.com redirect gets a consent page that names the host, and its approval redirects there with code, state and iss", async () => {
    const { status, client } = await registerClient(
      [CHATGPT_CALLBACK],
      "ChatGPT (test)",
    );
    expect([200, 201]).toContain(status);
    const { challenge } = await pkcePair();
    const state = stateOf();
    const start = await startAuthorize({
      clientId: client.client_id,
      redirectUri: CHATGPT_CALLBACK,
      challenge,
      state,
    });
    expect(start.status).toBe(200);
    const text = decode(start.html);
    expect(text).toContain("L'accès sera envoyé à");
    expect(text).toContain("chatgpt.com");
    const consent = await submitConsent({
      url: start.url,
      cookie: start.cookie,
      handle: start.handle,
      decision: "approve",
      accountProof: start.accountProof,
    });
    expect(consent.status).toBe(302);
    const location = new URL(consent.location ?? "");
    expect(`${location.origin}${location.pathname}`).toBe(CHATGPT_CALLBACK);
    expect(location.searchParams.get("code")).toBeTruthy();
    expect(location.searchParams.get("state")).toBe(state);
    expect(location.searchParams.get("iss")).toBe(BASE);
  });

  // changed by 11-02 (G4): a request that names nothing grantable now lists and grants mcp:tools.
  // At 58b2066 the page listed no scope, the token carried scope "" and /mcp served it in full;
  // /mcp still serves a token written that way (no enforcement change), which this file no longer
  // creates but oauth-multi-client.test.ts pins from the new side.
  it("a request with an empty scope renders the consent page with the mcp:tools line; its approval ends in a token with scope mcp:tools that /mcp serves", async () => {
    const { client } = await registerClient(
      [MISTRAL_CALLBACK],
      "Le Chat (test)",
    );
    const { verifier, challenge } = await pkcePair();
    const start = await startAuthorize({
      clientId: client.client_id,
      redirectUri: MISTRAL_CALLBACK,
      challenge,
      state: stateOf(),
      scope: "",
    });
    expect(start.status).toBe(200);
    expect(start.handle).not.toBe("");
    // changed by 11-02 (G4): the page lists the default scope and posts it as a hidden field.
    expect(start.html).toContain('name="scope" value="mcp:tools"');
    const form = new URLSearchParams({
      handle: start.handle,
      decision: "approve",
      account_proof: start.accountProof,
    });
    form.append("scope", "mcp:tools");
    const approved = await SELF.fetch(start.url, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Cookie: start.cookie,
        Origin: BASE,
      },
      body: form.toString(),
    });
    await approved.text();
    expect(approved.status).toBe(302);
    const code = new URL(
      approved.headers.get("Location") ?? "",
    ).searchParams.get("code");
    expect(code).toBeTruthy();
    const tokens = await exchangeCode({
      clientId: client.client_id,
      code: String(code),
      verifier,
      redirectUri: MISTRAL_CALLBACK,
    });
    // changed by 11-02 (G4): was "" at 58b2066, now the explicit default scope.
    expect(tokens.status).toBe(200);
    expect(tokens.json.scope).toBe("mcp:tools");
    const accessToken = String(tokens.json.access_token);
    const ping = await mcpRpc(
      accessToken,
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "ping", arguments: {} },
      },
      { protocolVersion: "2025-06-18" },
    );
    // The resource server never refused an empty scope (58b2066 served such a token in full);
    // 11-02 grants mcp:tools explicitly so the token an assistant gets is honest.
    expect(ping.status).toBe(200);
    expect(ping.body?.result?.structuredContent?.pong).toBe(true);
  });

  it("grantMetadataFor gives { v: 1, client, domain?, surface } and the props schema is strict today", () => {
    const hosted: ConsentDescription = {
      clientId: "https://client.example/oauth/metadata.json",
      clientName: "Client Example",
      clientDomain: "client.example",
      redirectUri: CHATGPT_CALLBACK,
      redirectHost: "chatgpt.com",
      redirectIsLoopback: false,
      scope: ["mcp:tools"],
    };
    expect(grantMetadataFor(hosted)).toEqual({
      v: 1,
      client: "Client Example",
      domain: "client.example",
      surface: "hosted",
    });
    const local: ConsentDescription = {
      clientId: "c",
      clientName: "Claude Code",
      redirectUri: "http://127.0.0.1:49152/callback",
      redirectHost: "127.0.0.1",
      redirectIsLoopback: true,
      scope: ["mcp:tools"],
    };
    expect(grantMetadataFor(local)).toEqual({
      v: 1,
      client: "Claude Code",
      surface: "local",
    });
    const props = {
      userId: "AbCdEfGhIjKlMnOp",
      authorizedAt: new Date().toISOString(),
    };
    expect(AccountPropsSchema.safeParse(props).success).toBe(true);
    expect(AccountPropsSchema.safeParse({ ...props, extra: "x" }).success).toBe(
      false,
    );
    expect(
      GrantMetadataSchema.safeParse({
        v: 1,
        client: "x",
        surface: "hosted",
        extra: "x",
      }).success,
    ).toBe(false);
  });

  it("readTaint is keyed by the account: a read from one grant taints the other grant of the same account", async () => {
    const { a, b } = await readerPair("p11-taint");
    const { id } = await acceptedMessage(a, b);
    // A second grant of b, through another redirect host.
    const other = await connectAndGetToken({
      redirectUri: CHATGPT_CALLBACK,
      email: b.email,
    });
    expect(other.accessToken).not.toBe(b.token);
    expect(await taintOf(b.id)).toBeNull();
    expect((await readTaint(env.DB, b.id, Date.now())).tainted).toBe(false);

    const read = await openMessage(other.accessToken, id);
    expect(read.isError).toBe(false);

    expect(await taintOf(b.id)).not.toBeNull();
    expect((await readTaint(env.DB, b.id, Date.now())).tainted).toBe(true);
    // The author of the brief read nothing: untainted.
    expect((await readTaint(env.DB, a.id, Date.now())).tainted).toBe(false);
    // The send of b from its first grant (other redirect host) is held by the same taint.
    const held = await callTool(b.token, "send_message", {
      to: a.email,
      ...sampleBrief("p11-taint"),
    });
    expect(held.structured?.status).toBe("pending");
    expect(holdSend).toBeTypeOf("function");
  });

  it("an /mcp POST without Origin passes; a foreign Origin is refused 403", async () => {
    const account = await accountWithClaude("p11-origin");
    const ping = {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "ping", arguments: {} },
    };
    const without = await mcpRpc(account.token, ping, {
      protocolVersion: "2025-06-18",
    });
    expect(without.status).toBe(200);
    const foreign = await mcpRpc(account.token, ping, {
      protocolVersion: "2025-06-18",
      headers: { Origin: "https://evil.example" },
    });
    expect(foreign.status).toBe(403);
    // The handler the Worker serves on /mcp, and the per-request meta it builds (era, clientCaps):
    // 11-03 adds the assistant kind to this shape.
    expect(mcpApiHandler.fetch).toBeTypeOf("function");
    const meta: RequestMeta = { era: undefined, clientCaps: undefined };
    expect(Object.keys(meta).sort()).toEqual(["clientCaps", "era"]);
  });

  it("UNKNOWN_ACCOUNT_TEXT is the Claude sentence of the unknown-account refusal", () => {
    expect(UNKNOWN_ACCOUNT_TEXT).toBe(
      "Compte inconnu : reconnectez ce Claude.",
    );
  });

  it("NAV_ITEMS has the /appareils item labelled « Assistants connectés » (plan 11-04, D172)", () => {
    const item = NAV_ITEMS.find((candidate) => candidate.href === "/appareils");
    expect(item?.key).toBe("appareils");
    expect(item?.label).toBe("Assistants connectés");
  });

  it("/installer/* is served by the static handler: an unknown file is its 404, so no page lives under it", async () => {
    const asset = await staticAssets.fetch(
      `${BASE}/installer/does-not-exist.png`,
    );
    expect(asset.status).toBe(404);
    expect(await asset.text()).toBe("Not found");
    const page = await SELF.fetch(`${BASE}/installer/does-not-exist.png`, {
      redirect: "manual",
    });
    expect(page.status).toBe(404);
    await page.text();
  });

  it("tools/list of a built server has exactly the 13 names of the compromised-model fixture", async () => {
    expect(CONNECTOR_TOOL_NAMES).toHaveLength(13);
    const account = await accountWithClaude("p11-tools");
    const listed = await mcpRpc(
      account.token,
      { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
      { protocolVersion: "2025-06-18" },
    );
    expect(listed.status).toBe(200);
    const names = ((listed.body?.result?.tools ?? []) as { name: string }[])
      .map((tool) => tool.name)
      .filter((name) => !SPIKE_TOOLS.includes(name));
    expect([...names].sort()).toEqual([...CONNECTOR_TOOL_NAMES].sort());
    // The factory the handler uses is the exported one.
    expect(typeof buildMcpServer).toBe("function");
  });
});
