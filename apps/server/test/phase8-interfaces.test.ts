// Wave 0 of phase 8 (plan 08-01): a typed, running proof that every v1 seam the reply thread and
// the copy buttons build on exists under the name and path recorded in the « Interface
// reconciliation » table of 08-01-SUMMARY.md. Imports are by actual path: typecheck fails if one
// disappears. The file keeps the name the phase-8 plans use (phase-N seams used by phase N+1).
// It never hard-codes the tool count: the connected names are compared with the golden file, so
// the test stays green when plan 08-03 adds reply_to_message to both.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  effectiveState,
  isRecallable,
  MESSAGE_ID_PATTERN,
} from "../src/core/message-state.ts";
import {
  AWAITING_DECISION,
  getRecipientView,
  listInbox,
  markTransmitted,
  readAccepted,
} from "../src/core/messages.ts";
import {
  getPendingView,
  holdSend,
  listOpenPendings,
  markRecipientInvalid,
  openPending,
  PENDING_TTL_MS,
  TAINT_TTL_MS,
} from "../src/core/policy/egress.ts";
import {
  closedGeneration,
  commitSend,
  MESSAGE_TTL_MS,
  prepareSend,
} from "../src/core/send-message.ts";
import {
  announceHeldSend,
  registerRelayTool,
  relayToolEffects,
} from "../src/mcp/register.ts";
import { buildMcpServer } from "../src/mcp/server.ts";
import {
  buildEnvelope,
  capText,
  holdRefusalText,
  listInboxText,
  PENDING_FIRST_LINE,
  pendingResultLines,
} from "../src/read/model-text.ts";
import { SITE_SHARED_PATHS, STATIC_PATHS } from "../src/static-assets.ts";
import { CommandBlock, CopyField } from "../src/ui/components.tsx";
import { CSP_NOTIFICATIONS, CSP_PAGE, renderPage } from "../src/ui/page.tsx";
import { BASE, mcpRpc } from "./helpers/oauth-flow.ts";
import { accountWithClaude } from "./helpers/phase3.ts";
import golden from "./tool-surface.golden.json";

const SPIKE_TOOLS = ["markdown_image_probe", "measure_text"];

describe("v1 seams phase 8 builds on", () => {
  it("exports each function under its actual name and path", () => {
    const functions = {
      // send core
      prepareSend,
      commitSend,
      closedGeneration,
      // egress policy
      holdSend,
      openPending,
      getPendingView,
      listOpenPendings,
      markRecipientInvalid,
      // recipient side
      getRecipientView,
      readAccepted,
      markTransmitted,
      listInbox,
      // message state
      effectiveState,
      isRecallable,
      // tool registration
      registerRelayTool,
      announceHeldSend,
      relayToolEffects,
      buildMcpServer,
      // text the model reads
      buildEnvelope,
      listInboxText,
      pendingResultLines,
      capText,
      holdRefusalText,
      // page shell and components
      renderPage,
      CopyField,
      CommandBlock,
    };
    for (const [name, value] of Object.entries(functions)) {
      expect(typeof value, name).toBe("function");
    }
  });

  it("keeps the constants the reply reuses", () => {
    expect(MESSAGE_ID_PATTERN.test(`msg_${"A".repeat(22)}`)).toBe(true);
    expect(MESSAGE_ID_PATTERN.test(`msg_${"A".repeat(21)}`)).toBe(false);
    expect(MESSAGE_TTL_MS / 86_400_000).toBe(30);
    expect(TAINT_TTL_MS).toBe(2 * 3600 * 1000);
    expect(PENDING_TTL_MS).toBe(30 * 60 * 1000);
    expect(typeof AWAITING_DECISION).toBe("string");
    expect(typeof PENDING_FIRST_LINE).toBe("string");
    expect(PENDING_FIRST_LINE.length).toBeGreaterThan(0);
  });

  it("serves the production tools/list of a connected account as pinned by the golden", async () => {
    const account = await accountWithClaude("p8-surface", "Surface Owner");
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
    // The eight tools of milestone 1 are all still there (08-03 only adds to the golden).
    for (const name of [
      "find_contacts",
      "list_inbox",
      "list_sent",
      "open_message",
      "ping",
      "send_message",
      "set_reminders",
      "whoami",
    ]) {
      expect(names, name).toContain(name);
    }
  });

  it("declares send_message as the egress tool of the real server", () => {
    const server = buildMcpServer({
      props: { userId: "u-p8-none", authorizedAt: new Date().toISOString() },
      env,
      meta: { era: undefined, clientCaps: undefined },
      waitUntil: () => undefined,
      grantId: "g-none",
    });
    const effects = relayToolEffects(server);
    expect(effects.get("send_message")).toBe("egress");
    expect(effects.get("list_inbox")).toBe("none");
    expect(effects.get("open_message")).toBe("read-third-party");
    expect([...effects.keys()].sort()).toEqual(
      expect.arrayContaining(golden.map((tool) => tool.name)),
    );
  });

  it("holds the exact policies the copy script will widen on a copy page only", () => {
    expect(CSP_PAGE).toBe(
      "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    );
    expect(CSP_NOTIFICATIONS).toBe(
      `${CSP_PAGE}; script-src 'self'; connect-src 'self'; worker-src 'self'`,
    );
  });

  it("holds the seven milestone-1 static paths", () => {
    expect(STATIC_PATHS).toEqual(
      expect.arrayContaining([
        "/assets/relay.css",
        "/assets/favicon.svg",
        "/assets/fonts/geist-sans-1.9.2.woff2",
        "/assets/fonts/geist-mono-regular-1.9.2.woff2",
        "/assets/fonts/OFL.txt",
        "/assets/push/sw.js",
        "/assets/push/activer.js",
      ]),
    );
    expect(
      STATIC_PATHS.filter(
        (path) =>
          path.startsWith("/assets/push/") ||
          path === "/assets/relay.css" ||
          path === "/assets/favicon.svg" ||
          path.startsWith("/assets/fonts/"),
      ),
    ).toHaveLength(7);
    // The two push scripts stay out of what the public site shares.
    expect(SITE_SHARED_PATHS).not.toContain("/assets/push/activer.js");
  });
});

interface ColumnRow {
  name: string;
  type: string;
  not_null: number;
  default_value: unknown;
}

async function columnsOf(table: string): Promise<ColumnRow[]> {
  const result = await env.DB.prepare(
    `SELECT name, type, "notnull" AS not_null, dflt_value AS default_value
       FROM pragma_table_info('${table}')`,
  ).all<ColumnRow>();
  return result.results;
}

describe("migration 0015_reply_thread", () => {
  it("follows 0014_pending_send_invitee and is followed by 0016_skills of phase 9 and 0017_brief_comfort of phase 10", () => {
    const names = (
      env as unknown as { TEST_MIGRATIONS: { name: string }[] }
    ).TEST_MIGRATIONS.map((migration) => migration.name).sort();
    expect(names.at(-1)).toMatch(/^0017_brief_comfort/);
    expect(names.at(-2)).toMatch(/^0016_skills/);
    expect(names.at(-3)).toMatch(/^0015_reply_thread/);
    expect(names.at(-4)).toMatch(/^0014_pending_send_invitee/);
  });

  it("adds nullable reply_to_id and thread_id to message without a default", async () => {
    const columns = await columnsOf("message");
    for (const name of ["reply_to_id", "thread_id"]) {
      const column = columns.find((entry) => entry.name === name);
      expect(column, name).toEqual({
        name,
        type: "TEXT",
        not_null: 0,
        default_value: null,
      });
    }
  });

  it("adds a nullable reply_to_id to pending_send", async () => {
    const column = (await columnsOf("pending_send")).find(
      (entry) => entry.name === "reply_to_id",
    );
    expect(column).toEqual({
      name: "reply_to_id",
      type: "TEXT",
      not_null: 0,
      default_value: null,
    });
  });

  it("creates message_thread_idx as a partial index on thread_id", async () => {
    const indexes = await env.DB.prepare(
      `SELECT name, "partial" AS is_partial FROM pragma_index_list('message')`,
    ).all<{ name: string; is_partial: number }>();
    const thread = indexes.results.find(
      (entry) => entry.name === "message_thread_idx",
    );
    expect(thread).toEqual({ name: "message_thread_idx", is_partial: 1 });
    const keyed = await env.DB.prepare(
      `SELECT name FROM pragma_index_info('message_thread_idx')`,
    ).all<{ name: string }>();
    expect(keyed.results.map((entry) => entry.name)).toEqual(["thread_id"]);
  });

  it("refuses a link that is not a msg_ id of 26 characters and accepts NULL", async () => {
    const sender = `u-p8-mig-s-${Date.now().toString(36)}`;
    const recipient = `u-p8-mig-r-${Date.now().toString(36)}`;
    for (const id of [sender, recipient]) {
      await env.DB.prepare(
        `INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt")
         VALUES (?1, 'Personne Test', ?2, 1, ?3, ?3)`,
      )
        .bind(id, `${id}@relay.invalid`, Date.now())
        .run();
    }
    const insert = (
      id: string,
      replyTo: string | null,
      thread: string | null,
    ) =>
      env.DB.prepare(
        `INSERT INTO message
           (id, sender_id, recipient_id, idem_key, state, content_sha256, size_chars, size_bytes,
            canon_v, created_at, expires_at, reply_to_id, thread_id)
         VALUES (?1, ?2, ?3, ?1, 'delivered', ?4, 1, 1, 1, ?5, ?6, ?7, ?8)`,
      )
        .bind(
          id,
          sender,
          recipient,
          "a".repeat(64),
          Date.now(),
          Date.now() + 1000,
          replyTo,
          thread,
        )
        .run();
    const root = `msg_${"R".repeat(22)}`;
    await insert(root, null, null);
    await insert(`msg_${"S".repeat(22)}`, root, root);
    await expect(
      insert(`msg_${"T".repeat(22)}`, "not-an-id", null),
    ).rejects.toThrow();
    await expect(
      insert(`msg_${"U".repeat(22)}`, null, `msg_${"V".repeat(21)}`),
    ).rejects.toThrow();
    const row = await env.DB.prepare(
      "SELECT reply_to_id, thread_id FROM message WHERE id = ?1",
    )
      .bind(root)
      .first<{ reply_to_id: string | null; thread_id: string | null }>();
    expect(row).toEqual({ reply_to_id: null, thread_id: null });
  });

  it("still serves the stylesheet of milestone 1 (nothing user-visible changed)", async () => {
    const response = await SELF.fetch(`${BASE}/assets/relay.css`);
    expect(response.status).toBe(200);
  });
});
