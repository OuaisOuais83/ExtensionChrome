// AUTH-04: a connection survives a day without any web session and lasts as long as it is used,
// up to an absolute cap; a revocation written in D1 stops /mcp and the refresh at once (KV is
// never touched in those tests); a D1 outage never kills a grant. Only `Date` is faked: the
// library's own expiry checks read Date.now(), Miniflare's KV eviction keeps the real clock.
import { env } from "cloudflare:workers";
import { OAuthError } from "@cloudflare/workers-oauth-provider";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mcpApiHandler } from "../src/mcp/handler.ts";
import {
  ABSOLUTE_GRANT_CAP_MS,
  ACCESS_TOKEN_TTL,
  grantIdFromToken,
  onTokenExchange,
  REFRESH_TOKEN_IDLE_TTL,
  REFRESH_TOKEN_TTL,
} from "../src/oauth/grants.ts";
import {
  authorizeAndApprove,
  CLAUDE_CALLBACK,
  type ConnectedSession,
  type ConsoleCapture,
  captureConsole,
  connectAndGetToken,
  exchangeCode,
  mcpRpc,
  refreshTokens,
  registerClient,
  TEST_EMAIL,
  TEST_NAME,
} from "./helpers/oauth-flow.ts";

const DAY_MS = 86_400_000;
const PROTOCOL = "2025-06-18";

let capture: ConsoleCapture;

beforeEach(() => {
  capture = captureConsole();
});

afterEach(() => {
  vi.useRealTimers();
  capture.restore();
});

function pingBody() {
  return {
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "ping", arguments: {} },
  };
}

function ping(token: string) {
  return mcpRpc(token, pingBody(), { protocolVersion: PROTOCOL });
}

// biome-ignore lint/suspicious/noExplicitAny: OAUTH_PROVIDER is attached to env by the provider at runtime
function oauthApi(): any {
  // biome-ignore lint/suspicious/noExplicitAny: same reason
  return (env as any).OAUTH_PROVIDER;
}

async function userId(): Promise<string> {
  const row = await env.DB.prepare('SELECT "id" FROM "user" WHERE "email" = ?1')
    .bind(TEST_EMAIL)
    .first<{ id: string }>();
  if (!row) {
    throw new Error("test user missing");
  }
  return row.id;
}

async function grantIdOf(session: ConnectedSession): Promise<string> {
  const unwrapped = await oauthApi().unwrapToken(session.accessToken);
  return unwrapped.grantId as string;
}

interface MirrorRow {
  grant_id: string;
  user_id: string;
  created_at: number;
  last_seen_at: number;
  revoked_at: number | null;
}

async function mirrorRow(grantId: string): Promise<MirrorRow | null> {
  return env.DB.prepare("SELECT * FROM connector_grant WHERE grant_id = ?1")
    .bind(grantId)
    .first<MirrorRow>();
}

// Refreshes with the latest refresh token and returns the rotated pair.
async function refresh(
  session: { clientId: string },
  refreshToken: string,
): Promise<{
  status: number;
  accessToken: string;
  refreshToken: string;
  error?: string;
}> {
  const result = await refreshTokens({
    clientId: session.clientId,
    refreshToken,
  });
  return {
    status: result.status,
    accessToken: String(result.json.access_token ?? ""),
    refreshToken: String(result.json.refresh_token ?? ""),
    error:
      typeof result.json.error === "string" ? result.json.error : undefined,
  };
}

describe("lifetimes and the D1 mirror", () => {
  it("fixes the decided lifetimes", () => {
    expect(ACCESS_TOKEN_TTL).toBe(3600);
    expect(REFRESH_TOKEN_TTL).toBe(90 * 86400);
    expect(REFRESH_TOKEN_IDLE_TTL).toBe(90 * 86400);
    expect(ABSOLUTE_GRANT_CAP_MS).toBe(365 * DAY_MS);
  });

  it("answers the code exchange with a one hour token and writes one mirror row", async () => {
    const { client } = await registerClient([CLAUDE_CALLBACK]);
    const authorized = await authorizeAndApprove({
      clientId: client.client_id,
      redirectUri: CLAUDE_CALLBACK,
    });
    const before = Date.now();
    const tokens = await exchangeCode({
      clientId: client.client_id,
      code: authorized.code,
      verifier: authorized.verifier,
      redirectUri: CLAUDE_CALLBACK,
    });
    expect(tokens.status).toBe(200);
    expect(tokens.json.expires_in).toBe(3600);

    const unwrapped = await oauthApi().unwrapToken(tokens.json.access_token);
    const row = await mirrorRow(unwrapped.grantId);
    expect(row).not.toBeNull();
    expect(row?.user_id).toBe(await userId());
    expect(row?.last_seen_at).toBe(row?.created_at);
    expect(row?.revoked_at).toBeNull();
    expect(row?.created_at).toBeGreaterThanOrEqual(before);
  });

  it("reads the grant id of a token like the library does, and refuses anything else", async () => {
    const session = await connectAndGetToken();
    const id = await userId();
    const grantId = await grantIdOf(session);
    expect(grantIdFromToken(session.accessToken, id)).toBe(grantId);
    expect(grantIdFromToken(session.refreshToken, id)).toBe(grantId);
    // Another account's id in front, or a shape that is not user:grant:secret.
    expect(grantIdFromToken(session.accessToken, "someoneelse01")).toBeNull();
    expect(grantIdFromToken(`${id}:${grantId}`, id)).toBeNull();
    expect(grantIdFromToken(`${id}:${grantId}:a:b`, id)).toBeNull();
    expect(grantIdFromToken(`${id}:short:secret`, id)).toBeNull();
    expect(grantIdFromToken(`${id}:${grantId}x:secret`, id)).toBeNull();
    expect(grantIdFromToken("", id)).toBeNull();
  });
});

describe("AUTH-04: a Claude that comes back later", () => {
  it("refreshes after 25 hours with no web session and calls tools again without consent", async () => {
    const session = await connectAndGetToken();
    const grantId = await grantIdOf(session);
    const created = (await mirrorRow(grantId))?.created_at ?? 0;
    expect((await ping(session.accessToken)).status).toBe(200);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 25 * 3600 * 1000);
    // No web session survives: the connection stands on its tokens alone, and no call below
    // carries a Cookie header.
    await env.DB.prepare("DELETE FROM session").run();

    expect((await ping(session.accessToken)).status).toBe(401);
    const renewed = await refresh(session, session.refreshToken);
    expect(renewed.status).toBe(200);
    const answer = await ping(renewed.accessToken);
    expect(answer.status).toBe(200);
    expect(JSON.stringify(answer.body)).toContain(TEST_EMAIL);

    const row = await mirrorRow(grantId);
    expect(row?.last_seen_at).toBeGreaterThan(created);
    expect(row?.revoked_at).toBeNull();
  });

  it("slides: a refresh at 80 days and another at 160 days both succeed", async () => {
    const session = await connectAndGetToken();
    const start = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });

    vi.setSystemTime(start + 80 * DAY_MS);
    const first = await refresh(session, session.refreshToken);
    expect(first.status).toBe(200);
    expect((await ping(first.accessToken)).status).toBe(200);

    vi.setSystemTime(start + 160 * DAY_MS);
    const second = await refresh(session, first.refreshToken);
    expect(second.status).toBe(200);
    expect((await ping(second.accessToken)).status).toBe(200);
  });

  it("ends a grant left untouched for 91 days with invalid_grant", async () => {
    const session = await connectAndGetToken();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 91 * DAY_MS);
    const late = await refresh(session, session.refreshToken);
    expect(late.status).toBe(400);
    expect(late.error).toBe("invalid_grant");
  });

  it("caps a grant at 365 days after the consent even when it refreshes every 80 days", async () => {
    const session = await connectAndGetToken();
    const grantId = await grantIdOf(session);
    const id = await userId();
    const start = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });

    let refreshToken = session.refreshToken;
    for (const day of [80, 160, 240, 320]) {
      vi.setSystemTime(start + day * DAY_MS);
      const step = await refresh(session, refreshToken);
      expect(step.status).toBe(200);
      refreshToken = step.refreshToken;
    }
    expect(
      (await oauthApi().listUserGrants(id)).items.some(
        (grant: { id: string }) => grant.id === grantId,
      ),
    ).toBe(true);

    vi.setSystemTime(start + 370 * DAY_MS);
    const refused = await refresh(session, refreshToken);
    expect(refused.status).toBe(400);
    expect(refused.error).toBe("invalid_grant");
    expect(
      (await oauthApi().listUserGrants(id)).items.some(
        (grant: { id: string }) => grant.id === grantId,
      ),
    ).toBe(false);
    expect((await mirrorRow(grantId))?.revoked_at).not.toBeNull();
  });
});

describe("revocation is strongly consistent", () => {
  it("refuses a still-valid access token and its refresh once the mirror row is revoked, KV untouched", async () => {
    const session = await connectAndGetToken();
    const grantId = await grantIdOf(session);
    expect((await ping(session.accessToken)).status).toBe(200);

    await env.DB.prepare(
      "UPDATE connector_grant SET revoked_at = ?2 WHERE grant_id = ?1",
    )
      .bind(grantId, Date.now())
      .run();

    // The token is still in KV and unexpired: only the D1 guard can refuse it.
    expect(await oauthApi().unwrapToken(session.accessToken)).not.toBeNull();
    const refused = await mcpRpc(session.accessToken, pingBody(), {
      protocolVersion: PROTOCOL,
    });
    expect(refused.status).toBe(401);
    const challenge = refused.headers.get("WWW-Authenticate") ?? "";
    expect(challenge.startsWith("Bearer ")).toBe(true);
    expect(challenge).toContain(
      'resource_metadata="http://localhost:8787/.well-known/oauth-protected-resource/mcp"',
    );

    // Same challenge, byte for byte, as the library sends for an invalid token.
    const library = await mcpRpc("not-a-real-token", pingBody(), {
      protocolVersion: PROTOCOL,
    });
    expect(library.status).toBe(401);
    expect(challenge).toBe(library.headers.get("WWW-Authenticate"));

    const refresh401 = await refresh(session, session.refreshToken);
    expect(refresh401.status).toBe(400);
    expect(refresh401.error).toBe("invalid_grant");
  });

  it("refuses a token whose grant has no mirror row", async () => {
    const session = await connectAndGetToken();
    const grantId = await grantIdOf(session);
    await env.DB.prepare("DELETE FROM connector_grant WHERE grant_id = ?1")
      .bind(grantId)
      .run();
    expect((await ping(session.accessToken)).status).toBe(401);
    expect((await refresh(session, session.refreshToken)).error).toBe(
      "invalid_grant",
    );
  });

  it("cascades with the account: deleting the user cuts every connection", async () => {
    const session = await connectAndGetToken({
      email: "cascade@relay.invalid",
    });
    expect((await ping(session.accessToken)).status).toBe(200);
    await env.DB.prepare('DELETE FROM "user" WHERE "email" = ?1')
      .bind("cascade@relay.invalid")
      .run();
    expect((await ping(session.accessToken)).status).toBe(401);
  });
});

describe("a D1 outage never kills a grant", () => {
  const brokenDb = {
    prepare() {
      throw new Error("d1 down");
    },
  };
  const props = {
    userId: "Abcdefgh12345678",
    authorizedAt: new Date().toISOString(),
  };

  for (const grantType of ["authorization_code", "refresh_token"] as const) {
    it(`answers temporarily_unavailable 503 on ${grantType}`, async () => {
      const call = onTokenExchange({
        grantType,
        userId: props.userId,
        grantId: "AbCdEfGh01234567",
        props,
        env: { DB: brokenDb } as unknown as Env,
      } as Parameters<typeof onTokenExchange>[0]);
      await expect(call).rejects.toBeInstanceOf(OAuthError);
      await expect(call).rejects.toMatchObject({
        code: "temporarily_unavailable",
        statusCode: 503,
      });
    });
  }

  it("answers invalid_grant, not 503, for a refresh past the cap even with D1 down", async () => {
    const call = onTokenExchange({
      grantType: "refresh_token",
      userId: props.userId,
      grantId: "AbCdEfGh01234567",
      props: {
        ...props,
        authorizedAt: new Date(Date.now() - 400 * DAY_MS).toISOString(),
      },
      env: { DB: brokenDb } as unknown as Env,
    } as Parameters<typeof onTokenExchange>[0]);
    await expect(call).rejects.toMatchObject({ code: "invalid_grant" });
  });

  it("answers /mcp with 503 and no challenge when the guard cannot read D1", async () => {
    const session = await connectAndGetToken();
    const id = await userId();
    const request = new Request(`${env.PUBLIC_BASE_URL}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${session.accessToken}`,
      },
      body: JSON.stringify(pingBody()),
    });
    const ctx = {
      props: { userId: id, authorizedAt: new Date().toISOString() },
      auth: {
        token: session.accessToken,
        audience: `${env.PUBLIC_BASE_URL}/mcp`,
        scope: ["mcp:tools"],
        userId: id,
        clientId: session.clientId,
      },
      waitUntil() {},
      passThroughOnException() {},
    } as unknown as ExecutionContext;
    const response = await mcpApiHandler.fetch(
      request,
      { PUBLIC_BASE_URL: env.PUBLIC_BASE_URL, DB: brokenDb } as unknown as Env,
      ctx,
    );
    expect(response.status).toBe(503);
    expect(response.headers.get("WWW-Authenticate")).toBeNull();
    // The grant itself is untouched.
    expect((await ping(session.accessToken)).status).toBe(200);
  });
});

describe("logs", () => {
  it("record outcomes only: no token, no grant id, no user id, no e-mail", async () => {
    const session = await connectAndGetToken();
    const grantId = await grantIdOf(session);
    const id = await userId();
    const renewed = await refresh(session, session.refreshToken);
    expect(renewed.status).toBe(200);
    await env.DB.prepare(
      "UPDATE connector_grant SET revoked_at = ?2 WHERE grant_id = ?1",
    )
      .bind(grantId, Date.now())
      .run();
    expect((await refresh(session, renewed.refreshToken)).status).toBe(400);

    const logs = capture.text();
    expect(logs).toContain('"grantOutcome":"recorded"');
    expect(logs).toContain('"grantOutcome":"refreshed"');
    expect(logs).toContain('"grantOutcome":"refused_revoked"');
    for (const secret of [
      session.accessToken,
      session.refreshToken,
      renewed.accessToken,
      renewed.refreshToken,
      grantId,
      id,
      TEST_EMAIL,
      TEST_NAME,
    ]) {
      expect(logs).not.toContain(secret);
    }
  });
});

// Phase-11 review F4 (rollback availability): the refresh reads the age of a grant with a tolerant
// schema. Props written by a later build (a new key, a kind this build does not know) still
// refresh; a grant is revoked only on a real age proof (a finite authorizedAt beyond the cap);
// props that cannot prove their age are refused without revoking anything.
describe("the refresh reads the grant age with a tolerant schema (F4)", () => {
  let accounts = 0;
  async function liveGrant(prefix: string) {
    accounts += 1;
    const email = `${prefix}-${accounts}@relay.invalid`;
    const session = await connectAndGetToken({ email });
    const grantId = await grantIdOf(session);
    const row = await mirrorRow(grantId);
    if (!row) {
      throw new Error("mirror row missing");
    }
    return { session, grantId, userId: row.user_id };
  }

  function exchange(
    grant: { grantId: string; userId: string },
    props: unknown,
  ) {
    return onTokenExchange({
      grantType: "refresh_token",
      userId: grant.userId,
      grantId: grant.grantId,
      props,
      env,
    } as Parameters<typeof onTokenExchange>[0]);
  }

  for (const [label, extra] of [
    ["an unknown key", { future: "x" }],
    ["a kind this build does not know", { assistant: "gemini" }],
    ["both", { assistant: "claude", scopeHint: ["a", "b"], v: 2 }],
  ] as const) {
    it(`refreshes props that carry ${label}`, async () => {
      const grant = await liveGrant("f4-extra");
      await expect(
        exchange(grant, {
          userId: grant.userId,
          authorizedAt: new Date().toISOString(),
          ...extra,
        }),
      ).resolves.toBeUndefined();
      expect((await mirrorRow(grant.grantId))?.revoked_at).toBeNull();
      expect(capture.text()).toContain('"grantOutcome":"refreshed"');
    });
  }

  it("still revokes on a real age proof, unknown keys or not", async () => {
    const grant = await liveGrant("f4-old");
    const call = exchange(grant, {
      userId: grant.userId,
      authorizedAt: new Date(Date.now() - 400 * DAY_MS).toISOString(),
      future: "x",
    });
    await expect(call).rejects.toMatchObject({ code: "invalid_grant" });
    expect((await mirrorRow(grant.grantId))?.revoked_at).not.toBeNull();
  });

  for (const [label, props] of [
    ["no authorizedAt", (id: string) => ({ userId: id })],
    [
      "an authorizedAt that is not a date",
      (id: string) => ({ userId: id, authorizedAt: "yesterday" }),
    ],
    [
      "an authorizedAt that is a number",
      (id: string) => ({ userId: id, authorizedAt: Date.now() }),
    ],
    ["no props at all", (_id: string) => undefined],
  ] as const) {
    it(`fails closed on ${label} without revoking it or any other grant`, async () => {
      const other = await liveGrant("f4-other");
      const grant = await liveGrant("f4-bad");
      const call = exchange(grant, props(grant.userId));
      await expect(call).rejects.toBeInstanceOf(OAuthError);
      // Not invalid_grant: the library would delete the grant (rollback must not destroy grants).
      await expect(call).rejects.not.toMatchObject({ code: "invalid_grant" });
      expect((await mirrorRow(grant.grantId))?.revoked_at).toBeNull();
      expect((await mirrorRow(other.grantId))?.revoked_at).toBeNull();
      // The other account keeps refreshing and calling tools.
      const renewed = await refresh(other.session, other.session.refreshToken);
      expect(renewed.status).toBe(200);
      expect((await ping(renewed.accessToken)).status).toBe(200);
      expect(capture.text()).toContain(
        '"grantOutcome":"refused_unreadable_props"',
      );
    });
  }
});
