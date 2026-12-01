// Wave 0 of phase 04.1: a typed, running proof that every phase-4 interface this phase builds on
// exists under the name and path recorded in the « Interface reconciliation » table of
// 04.1-01-SUMMARY.md, that the phase's single migration (0011_notifications) holds what the
// later plans read and write, and that the stylesheet's class set is still the one phase 3 left.
// Imports are by actual path, so typecheck fails if one disappears.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { isSameOriginPost, readSession } from "../src/auth/internal.ts";
import { safeNext } from "../src/auth/next-url.ts";
import { listInbox } from "../src/core/messages.ts";
import { dispatchNotification } from "../src/core/notify.ts";
import {
  fmtDuration,
  readTaint,
  runEgressMaintenance,
  TAINT_TTL_MS,
} from "../src/core/policy/egress.ts";
import {
  admitAndCommit,
  admitBucket,
  admitCall,
  cleanupBuckets,
  LIMITS,
  windowStart,
} from "../src/core/policy/limits.ts";
import index from "../src/index.ts";
import { LogEventSchema, logEvent, ROUTE_TEMPLATES } from "../src/log.ts";
import {
  type RelayToolContext,
  registerRelayTool,
  relayToolEffects,
  type ToolStep,
} from "../src/mcp/register.ts";
import { buildMcpServer } from "../src/mcp/server.ts";
import { listInboxStep } from "../src/mcp/tools/list-inbox.ts";
import { requireUser } from "../src/pages/contacts.tsx";
import {
  holdRefusalText,
  LIST_MAX_MESSAGES,
  listInboxText,
} from "../src/read/model-text.ts";
import { STATIC_PATHS, staticAssets } from "../src/static-assets.ts";
import { currentPendingCount } from "../src/ui/nav-context.ts";
import {
  CSP_AUTHORIZE,
  CSP_PAGE,
  fr,
  NAV_ITEMS,
  Page,
  pageHeaders,
} from "../src/ui/page.tsx";
import {
  assertServerAuthoredText,
  CONNECTOR_TOOL_NAMES,
} from "./helpers/compromised-model.ts";
import { CURRENT_CSS_CLASSES, classSetOf } from "./helpers/css-classes.ts";
import { BASE, captureConsole, mcpRpc } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  callTool,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import {
  acceptedMessage,
  openMessage,
  seedAcceptedMessage,
  tableSnapshot,
  taintOf,
} from "./helpers/phase4.ts";
import golden from "./tool-surface.golden.json";

const SPIKE_TOOLS = ["markdown_image_probe", "measure_text"];

let counter = 0;
function unique(): string {
  counter += 1;
  return `${Date.now().toString(36)}${counter}`;
}

function randomId22(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function insertUser(prefix: string): Promise<string> {
  const id = `u-p41-${prefix}-${unique()}`;
  await env.DB.prepare(
    `INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt")
     VALUES (?1, 'Personne Test', ?2, 1, ?3, ?3)`,
  )
    .bind(id, `${id}@relay.invalid`, Date.now())
    .run();
  return id;
}

const B64URL_87 = "B".repeat(87);
const B64URL_22 = "a".repeat(22);

interface PushRow {
  id?: string;
  endpoint?: string;
  p256dh?: string;
  auth?: string;
  service?: string;
}

function insertPush(userId: string, row: PushRow = {}) {
  return env.DB.prepare(
    `INSERT INTO push_subscription (id, user_id, endpoint, p256dh, auth, service, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
  )
    .bind(
      row.id ?? `psh_${randomId22()}`,
      userId,
      row.endpoint ?? `https://push.example.test/${unique()}`,
      row.p256dh ?? B64URL_87,
      row.auth ?? B64URL_22,
      row.service ?? "google",
      Date.now(),
    )
    .run();
}

async function refused(statement: Promise<unknown>): Promise<void> {
  await expect(statement).rejects.toThrow();
}

describe("phase-4 interfaces named in the reconciliation table", () => {
  it("exports each function under its actual name", () => {
    const functions = {
      registerRelayTool,
      relayToolEffects,
      buildMcpServer,
      listInboxStep,
      listInbox,
      readTaint,
      fmtDuration,
      runEgressMaintenance,
      admitBucket,
      admitCall,
      admitAndCommit,
      cleanupBuckets,
      windowStart,
      dispatchNotification,
      isSameOriginPost,
      readSession,
      safeNext,
      requireUser,
      currentPendingCount,
      pageHeaders,
      Page,
      fr,
      holdRefusalText,
      listInboxText,
      assertServerAuthoredText,
      logEvent,
      mcpRpc,
      callTool,
      accountWithClaude,
      insertContactPair,
      acceptedMessage,
      seedAcceptedMessage,
      openMessage,
      taintOf,
      tableSnapshot,
    };
    for (const [name, value] of Object.entries(functions)) {
      expect(typeof value, name).toBe("function");
    }
    expect(typeof index.fetch).toBe("function");
    expect(typeof index.scheduled).toBe("function");
    expect(typeof staticAssets.fetch).toBe("function");
  });

  it("keeps the constants and shapes the phase reads", () => {
    expect(TAINT_TTL_MS).toBe(2 * 3600 * 1000);
    expect(fmtDuration(TAINT_TTL_MS)).toMatch(/2/);
    expect(LIMITS.callsPerMinutePerGrant).toBe(60);
    expect(LIST_MAX_MESSAGES).toBe(50);
    expect(CSP_PAGE).toContain("default-src");
    expect(CSP_AUTHORIZE).toContain("default-src");
    expect(NAV_ITEMS.map((item) => item.key)).toEqual([
      "messages",
      "envoyes",
      "contacts",
      "installer",
      "appareils",
      "securite",
      "connexion",
      "deconnexion",
    ]);
    expect(STATIC_PATHS).toContain("/assets/relay.css");
    expect(CONNECTOR_TOOL_NAMES.sort()).toEqual(
      golden.map((tool) => tool.name).sort(),
    );
    // The context a tool is registered with carries the grant (04-08): this does not compile
    // without it.
    const shape: Pick<RelayToolContext, "grantId" | "waitUntil"> = {
      grantId: "g",
      waitUntil: () => undefined,
    };
    expect(shape.grantId).toBe("g");
    const step: ToolStep = {
      result: { content: [] },
      outcome: "ok",
    };
    expect(step.outcome).toBe("ok");
  });

  it("serves the production tools/list of a connected account as pinned by the golden", async () => {
    const account = await accountWithClaude("p41-surface", "Surface Owner");
    const listed = await mcpRpc(
      account.token,
      { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
      { protocolVersion: "2025-06-18" },
    );
    expect(listed.status).toBe(200);
    const names = ((listed.body?.result?.tools ?? []) as { name: string }[])
      .map((tool) => tool.name)
      .filter((name) => !SPIKE_TOOLS.includes(name))
      .sort();
    expect(names).toEqual(golden.map((tool) => tool.name).sort());
  });

  it("registers a production tool with a declared effect on the real server", () => {
    const capture = captureConsole();
    try {
      const server = buildMcpServer({
        props: { userId: "u-p41-none", authorizedAt: new Date().toISOString() },
        env,
        meta: { era: undefined, clientCaps: undefined },
        waitUntil: () => undefined,
        grantId: "g-none",
      });
      const effects = relayToolEffects(server);
      expect([...effects.keys()].sort()).toEqual(
        expect.arrayContaining(golden.map((tool) => tool.name)),
      );
    } finally {
      capture.restore();
    }
  });
});

describe("migration 0011_notifications", () => {
  it("is the eleventh migration of the directory, still in place after phase 5", () => {
    // Phase 5 (05-01) adds 0012_lifecycle after it: this test pins the position of 0011 and the
    // count up to it, and phase4-interfaces.test.ts pins the highest migration.
    const names = (
      env as unknown as { TEST_MIGRATIONS: { name: string }[] }
    ).TEST_MIGRATIONS.map((migration) => migration.name).sort();
    expect(names.slice(0, 11).at(-1)).toMatch(/^0011_notifications/);
    expect(names.slice(0, 11)).toHaveLength(11);
    expect(
      names.slice(11).every((name) => /^00(1[2-9]|[2-9]\d)_/.test(name)),
    ).toBe(true);
  });

  it("leaves the message state list as phase 3 defined it", async () => {
    const row = await env.DB.prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'message'",
    ).first<{ sql: string }>();
    expect(row?.sql).toContain(
      "state IN ('delivered', 'accepted', 'refused', 'read', 'recalled', 'expired')",
    );
  });

  it("adds a nullable reminded_at column to message and nothing else", async () => {
    const columns = await env.DB.prepare(
      "SELECT name, type, \"notnull\" AS not_null FROM pragma_table_info('message')",
    ).all<{ name: string; type: string; not_null: number }>();
    const column = columns.results.find(
      (entry) => entry.name === "reminded_at",
    );
    expect(column).toEqual({
      name: "reminded_at",
      type: "INTEGER",
      not_null: 0,
    });
  });

  it("stores one reminder_pref row per user and refuses an invalid one", async () => {
    const userId = await insertUser("pref");
    const insert = (id: string, enabled: number, via: string) =>
      env.DB.prepare(
        `INSERT INTO reminder_pref (user_id, enabled, updated_at, updated_via)
         VALUES (?1, ?2, ?3, ?4)`,
      )
        .bind(id, enabled, Date.now(), via)
        .run();
    await insert(userId, 0, "claude");
    await refused(insert(userId, 1, "web"));
    const other = await insertUser("pref-b");
    await refused(insert(other, 2, "web"));
    await refused(insert(other, -1, "web"));
    await refused(insert(other, 1, "email"));
    await insert(other, 1, "web");
  });

  it("accepts a valid push_subscription and refuses each invalid one", async () => {
    const userId = await insertUser("push");
    await insertPush(userId);
    await refused(insertPush(userId, { id: `psx_${randomId22()}` }));
    await refused(insertPush(userId, { id: `psh_${"A".repeat(21)}` }));
    await refused(insertPush(userId, { id: `psh_${"A".repeat(23)}` }));
    await refused(
      insertPush(userId, { endpoint: "http://push.example.test/a" }),
    );
    await refused(
      insertPush(userId, {
        endpoint: `https://push.example.test/${"a".repeat(1100)}`,
      }),
    );
    await refused(insertPush(userId, { p256dh: "B".repeat(86) }));
    await refused(insertPush(userId, { p256dh: "B".repeat(88) }));
    await refused(insertPush(userId, { auth: "a".repeat(21) }));
    await refused(insertPush(userId, { auth: "a".repeat(23) }));
    await refused(insertPush(userId, { service: "samsung" }));
    // A second row with the same endpoint.
    const endpoint = `https://push.example.test/dup-${unique()}`;
    await insertPush(userId, { endpoint });
    await refused(insertPush(userId, { endpoint }));
    for (const service of ["google", "mozilla", "apple", "microsoft"]) {
      await insertPush(userId, { service });
    }
    const row = await env.DB.prepare(
      "SELECT failure_count AS n, expires_at, last_success_at, last_failure_at FROM push_subscription WHERE endpoint = ?1",
    )
      .bind(endpoint)
      .first<Record<string, number | null>>();
    expect(row).toEqual({
      n: 0,
      expires_at: null,
      last_success_at: null,
      last_failure_at: null,
    });
    await refused(
      env.DB.prepare(
        "UPDATE push_subscription SET failure_count = -1 WHERE endpoint = ?1",
      )
        .bind(endpoint)
        .run(),
    );
  });

  it("deletes both tables' rows with the user (cascade)", async () => {
    const userId = await insertUser("cascade");
    await env.DB.prepare(
      `INSERT INTO reminder_pref (user_id, enabled, updated_at, updated_via)
       VALUES (?1, 0, ?2, 'web')`,
    )
      .bind(userId, Date.now())
      .run();
    await insertPush(userId);
    await insertPush(userId);
    await env.DB.prepare('DELETE FROM "user" WHERE "id" = ?1')
      .bind(userId)
      .run();
    for (const table of ["reminder_pref", "push_subscription"]) {
      const row = await env.DB.prepare(
        `SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?1`,
      )
        .bind(userId)
        .first<{ n: number }>();
      expect(row?.n, table).toBe(0);
    }
  });

  it("indexes push_subscription by user", async () => {
    const row = await env.DB.prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'push_subscription_user_idx'",
    ).first<{ sql: string }>();
    expect(row?.sql).toContain("push_subscription(user_id)");
  });
});

describe("the log seam of phase 04.1", () => {
  it("knows the notification routes and the four events", () => {
    expect(ROUTE_TEMPLATES).toContain("/notifications");
    expect(ROUTE_TEMPLATES).toContain("/notifications/:action");
    for (const event of [
      "reminder_pref",
      "push_send",
      "push_subscription",
      "push_cleanup",
    ]) {
      expect(LogEventSchema.safeParse({ event }).success, event).toBe(true);
    }
  });
});

describe("the stylesheet", () => {
  it("has exactly the phase-3 class set plus the phase-6 classes (phase 04.1 adds none)", async () => {
    // UI-SPEC D92 adds an attribute rule ([hidden]) only, never a class.
    const response = await SELF.fetch(`${BASE}/assets/relay.css`);
    expect(response.status).toBe(200);
    // Compared with the one class-set definition (single definition since 07-01).
    expect(classSetOf(await response.text())).toEqual(CURRENT_CSS_CLASSES);
  });
});

describe("a message sent to a recipient in a fresh database", () => {
  let sender: Awaited<ReturnType<typeof accountWithClaude>>;
  beforeAll(async () => {
    sender = await accountWithClaude("p41-sender", "Expéditeur Test");
  });

  it("starts with reminded_at NULL on a real send", async () => {
    const recipient = await accountWithClaude("p41-recipient", "Destinataire");
    await insertContactPair(sender.id, recipient.id);
    const sent = await callTool(sender.token, "send_message", {
      to: recipient.email,
      ...sampleBrief(),
    });
    expect(sent.isError).toBe(false);
    const id = String(sent.structured?.messageId);
    const row = await env.DB.prepare(
      "SELECT reminded_at FROM message WHERE id = ?1",
    )
      .bind(id)
      .first<{ reminded_at: number | null }>();
    expect(row).toEqual({ reminded_at: null });
  });
});
