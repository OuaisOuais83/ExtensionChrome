// Wave 0 of phase 5 (plan 05-01): a typed, running proof that every phase-3, phase-4 and phase-04.1
// interface this phase builds on exists under the name and path recorded in the « Interface
// reconciliation » table of 05-01-SUMMARY.md, that the phase's migration (0012_lifecycle, numbered
// after 0011_notifications of the inserted phase 04.1) holds what the later plans read and write,
// and that the stylesheet's class set is still the one phase 3 left. Imports are by actual path,
// so typecheck fails if one disappears. The file keeps the name the phase-5 plans use.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { isSameOriginPost, readSession } from "../src/auth/internal.ts";
import { safeNext } from "../src/auth/next-url.ts";
import {
  acceptInvitation,
  confirmRequest,
  createInvitation,
  declineInvitation,
  getInvitationForViewer,
  getRequestForInviter,
  listContactsPage,
  rejectRequest,
} from "../src/core/contacts.ts";
import {
  AWAITING_DECISION,
  decideMessage,
  getRecipientView,
  listInbox,
  readAccepted,
} from "../src/core/messages.ts";
import {
  dispatchNotification,
  notificationId,
  notificationStatement,
  readNotification,
} from "../src/core/notify.ts";
import {
  cancelPending,
  countOpenPendings,
  expirePendings,
  fmtDuration,
  getPendingForOwner,
  holdSend,
  listOpenPendings,
  markTainted,
  PENDING_TTL_MS,
  readTaint,
  runEgressMaintenance,
  TAINT_TTL_MS,
} from "../src/core/policy/egress.ts";
import {
  admitAndCommit,
  admitBucket,
  admitCall,
  admitSend,
  cleanupBuckets,
  LIMITS,
  releaseBucket,
  windowStart,
} from "../src/core/policy/limits.ts";
import { dispatchArrivalPush } from "../src/core/push.ts";
import {
  claimReminder,
  getReminderPref,
  setReminderPref,
} from "../src/core/reminders.ts";
import { resolveContacts } from "../src/core/resolve-contact.ts";
import {
  commitSend,
  MESSAGE_TTL_MS,
  prepareSend,
  sendMessage,
} from "../src/core/send-message.ts";
import index from "../src/index.ts";
import { LogEventSchema, ROUTE_TEMPLATES } from "../src/log.ts";
import {
  type RelayToolContext,
  registerRelayTool,
  relayToolEffects,
  type ToolEffect,
  type ToolStep,
} from "../src/mcp/register.ts";
import { buildMcpServer } from "../src/mcp/server.ts";
import {
  LIST_INBOX_TAINTS,
  listInboxForModel,
  listInboxStep,
  registerListInboxTool,
} from "../src/mcp/tools/list-inbox.ts";
import {
  openMessageForModel,
  openMessageStep,
  registerOpenMessageTool,
} from "../src/mcp/tools/open-message.ts";
import { listConnectedClaudes } from "../src/oauth/grants.ts";
import {
  contactsGet,
  Moment,
  redirect,
  requireUser,
} from "../src/pages/contacts.tsx";
import { envoisEnAttenteGet } from "../src/pages/envois-en-attente.tsx";
import { messagesGet } from "../src/pages/messages.tsx";
import { safeDisplayName } from "../src/read/display-name.ts";
import {
  buildEnvelope,
  contactCandidateLine,
  NOT_FOUND_TEXT,
  pendingCountText,
  TAINT_FAILED_TEXT,
} from "../src/read/model-text.ts";
import { staticAssets } from "../src/static-assets.ts";
import {
  Alert,
  type AlertProps,
  Button,
  type ButtonProps,
  Card,
  CommandBlock,
  DefinitionList,
  Details,
  JumpLinks,
  ListRow,
  type ListRowProps,
  Tag,
  UntrustedBlock,
  UntrustedInline,
} from "../src/ui/components.tsx";
import { currentPendingCount } from "../src/ui/nav-context.ts";
import {
  fmtDay,
  fmtInt,
  fmtTime,
  fr,
  type NavKey,
  Page,
  plural,
  renderStatus,
  type StatusCustomCopy,
} from "../src/ui/page.tsx";
import { runVaultMaintenance } from "../src/vault/rewrap.ts";
import { CURRENT_CSS_CLASSES, classSetOf } from "./helpers/css-classes.ts";
import { BASE, mcpRpc } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  callTool,
  countRows,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import { invitationOf, person } from "./helpers/phase3-journey.ts";
import {
  acceptedMessage,
  markersOf,
  openMessage,
  pendingRows,
  readerPair,
  seedAcceptedMessage,
  setDisplayName,
  tableSnapshot,
  taintOf,
} from "./helpers/phase4.ts";
import { decode, page, post } from "./helpers/signin.ts";
import golden from "./tool-surface.golden.json";

const SPIKE_TOOLS = ["markdown_image_probe", "measure_text"];

// The production tools of phases 4, 04.1, 5 (list_sent) and 10 (get_brief_template), as the golden pins them.
const PRODUCTION_TOOLS = [
  "find_contacts",
  "get_brief_template",
  "list_inbox",
  "list_sent",
  "open_message",
  "ping",
  "reply_to_message",
  "send_brief_version",
  "send_to_list",
  "send_message",
  "set_reminders",
  "share_skill",
  "whoami",
];

function tableSql(name: string): Promise<string> {
  return env.DB.prepare(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?1",
  )
    .bind(name)
    .first<{ sql: string }>()
    .then((row) => row?.sql ?? "");
}

function migrations(): { name: string; queries: string[] }[] {
  return (
    env as unknown as { TEST_MIGRATIONS: { name: string; queries: string[] }[] }
  ).TEST_MIGRATIONS.slice().sort((a, b) => a.name.localeCompare(b.name));
}

describe("phase-3, phase-4 and phase-04.1 interfaces named in the reconciliation table", () => {
  it("exports each function under its actual name", () => {
    const functions = {
      // phase 3 core
      prepareSend,
      commitSend,
      sendMessage,
      resolveContacts,
      getRecipientView,
      decideMessage,
      readAccepted,
      listInbox,
      notificationStatement,
      notificationId,
      readNotification,
      dispatchNotification,
      createInvitation,
      getInvitationForViewer,
      acceptInvitation,
      declineInvitation,
      listContactsPage,
      getRequestForInviter,
      confirmRequest,
      rejectRequest,
      listConnectedClaudes,
      runVaultMaintenance,
      // phase 4 core and tools
      markTainted,
      readTaint,
      holdSend,
      getPendingForOwner,
      cancelPending,
      expirePendings,
      runEgressMaintenance,
      listOpenPendings,
      countOpenPendings,
      fmtDuration,
      admitBucket,
      releaseBucket,
      cleanupBuckets,
      admitCall,
      admitSend,
      admitAndCommit,
      windowStart,
      openMessageStep,
      openMessageForModel,
      registerOpenMessageTool,
      listInboxStep,
      listInboxForModel,
      registerListInboxTool,
      registerRelayTool,
      relayToolEffects,
      buildMcpServer,
      buildEnvelope,
      contactCandidateLine,
      pendingCountText,
      safeDisplayName,
      // phase 04.1
      claimReminder,
      getReminderPref,
      setReminderPref,
      dispatchArrivalPush,
      // pages and shell
      messagesGet,
      envoisEnAttenteGet,
      contactsGet,
      requireUser,
      redirect,
      Moment,
      isSameOriginPost,
      readSession,
      safeNext,
      renderStatus,
      Page,
      fr,
      fmtDay,
      fmtTime,
      fmtInt,
      plural,
      currentPendingCount,
      // components
      Alert,
      Button,
      Card,
      CommandBlock,
      DefinitionList,
      Details,
      JumpLinks,
      ListRow,
      Tag,
      UntrustedBlock,
      UntrustedInline,
      // test helpers
      accountWithClaude,
      callTool,
      insertContactPair,
      readerPair,
      acceptedMessage,
      seedAcceptedMessage,
      openMessage,
      markersOf,
      setDisplayName,
      taintOf,
      pendingRows,
      tableSnapshot,
      invitationOf,
      person,
      mcpRpc,
    };
    for (const [name, value] of Object.entries(functions)) {
      expect(typeof value, name).toBe("function");
    }
    expect(typeof index.fetch).toBe("function");
    expect(typeof index.scheduled).toBe("function");
    expect(typeof staticAssets.fetch).toBe("function");
  });

  it("keeps the constants and shapes the phase reads", () => {
    expect(MESSAGE_TTL_MS).toBe(30 * 24 * 3600 * 1000);
    expect(TAINT_TTL_MS).toBe(2 * 3600 * 1000);
    expect(PENDING_TTL_MS).toBe(30 * 60 * 1000);
    expect(LIMITS.callsPerMinutePerGrant).toBe(60);
    expect(LIST_INBOX_TAINTS).toBe(false);
    expect(NOT_FOUND_TEXT).toBe(
      "Aucun message accessible avec cet identifiant.",
    );
    expect(TAINT_FAILED_TEXT).toContain("Lecture impossible");
    // The shared « en attente de décision » predicate (04.1-01): an expired message is not pending.
    expect(AWAITING_DECISION).toContain("m.state = 'delivered'");
    expect(AWAITING_DECISION).toContain("m.expires_at > ?2");
    expect(AWAITING_DECISION).toContain("m.ciphertext IS NOT NULL");
    // Outside a request the nav context is empty.
    expect(currentPendingCount()).toBeNull();
    const effects: ToolEffect[] = [
      "none",
      "read-third-party",
      "egress",
      "self-setting",
    ];
    expect(effects).toHaveLength(4);
    const step: ToolStep = { result: { content: [] }, outcome: "ok" };
    expect(step.outcome).toBe("ok");
    const shape: Pick<RelayToolContext, "grantId" | "waitUntil"> = {
      grantId: "g",
      waitUntil: () => undefined,
    };
    expect(shape.grantId).toBe("g");
  });

  it("accepts the component props and status copy the phase-5 pages use", () => {
    // Compile-time proof (satisfies) plus a render of each shape.
    const row = {
      title: "a@b.test",
      headingLevel: 2,
    } satisfies ListRowProps;
    const button = {
      variant: "danger",
      type: "submit",
    } satisfies ButtonProps;
    const alert = { kind: "info" } satisfies AlertProps;
    const copy = {
      heading: "h",
      body: "b",
      action: "a",
      actionPost: { path: "/deconnexion", next: "/envois" },
    } satisfies StatusCustomCopy;
    const key: NavKey = "envois";
    expect(row.headingLevel).toBe(2);
    expect(button.variant).toBe("danger");
    expect(alert.kind).toBe("info");
    expect(copy.actionPost.path).toBe("/deconnexion");
    expect(key).toBe("envois");
    const html = [
      Tag({ variant: "neutral", icon: "mail", children: "Livré" }),
      UntrustedBlock({
        author: "self-claude",
        parts: [{ label: "Titre", text: "t" }],
      }),
    ]
      .map(String)
      .join("");
    expect(html).toContain("tag--neutral");
    expect(html).toContain("Écrit par votre Claude, contenu non vérifié");
    expect(html).not.toContain("untrusted-who");
  });

  it("serves the production tools/list of a connected account as pinned by the golden", async () => {
    const account = await accountWithClaude("p5-surface", "Surface Owner");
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
    expect(names).toEqual(PRODUCTION_TOOLS);
  });

  it("declares an effect for every production tool on the real server", () => {
    const server = buildMcpServer({
      props: { userId: "u-p5-none", authorizedAt: new Date().toISOString() },
      env,
      meta: { era: undefined, clientCaps: undefined },
      waitUntil: () => undefined,
      grantId: "g-none",
    });
    const effects = relayToolEffects(server);
    expect([...effects.keys()].sort()).toEqual(
      expect.arrayContaining(PRODUCTION_TOOLS),
    );
    expect(effects.get("set_reminders")).toBe("self-setting");
    expect(effects.get("open_message")).toBe("read-third-party");
    expect(effects.get("send_message")).toBe("egress");
    expect(effects.get("list_inbox")).toBe("none");
  });

  it("runs the hourly egress maintenance on a database that holds nothing to do", async () => {
    await expect(
      runEgressMaintenance(env.DB, Date.now()),
    ).resolves.toBeUndefined();
  });

  it("answers the closed shapes the phase tells apart (recipient view kinds, inbox tags)", async () => {
    const { a, b } = await readerPair("p5-kinds");
    const read = await seedAcceptedMessage(a.id, b.id, {
      title: "Lu",
      body: "corps",
      state: "read",
    });
    const refused = await seedAcceptedMessage(a.id, b.id, {
      title: "Refusé",
      body: "corps",
      state: "refused",
    });
    const delivered = await seedAcceptedMessage(a.id, b.id, {
      title: "Livré",
      body: "corps",
      state: "delivered",
    });
    const expired = await seedAcceptedMessage(a.id, b.id, {
      title: "Expiré",
      body: "corps",
      state: "accepted",
      expiresAt: 1000,
    });
    const now = Date.now();
    // A read message is « accepted » for the recipient page; readAt tells it apart.
    const readView = await getRecipientView(env.DB, read, b.id, now);
    expect(readView.kind).toBe("accepted");
    expect(
      readView.kind === "accepted" ? readView.meta.readAt : null,
    ).not.toBeNull();
    expect((await getRecipientView(env.DB, refused, b.id, now)).kind).toBe(
      "refused",
    );
    expect((await getRecipientView(env.DB, delivered, b.id, now)).kind).toBe(
      "delivered",
    );
    // 05-03 (UI-SPEC D49): the validity that ended is « expired », not the generic « unavailable ».
    expect((await getRecipientView(env.DB, expired, b.id, now)).kind).toBe(
      "expired",
    );
    // The sender is no oracle: the same answer as an unknown id.
    expect((await getRecipientView(env.DB, read, a.id, now)).kind).toBe(
      "not_found",
    );
    const inbox = await listInbox(env.DB, b.id, now);
    const tags = new Map(
      [...inbox.pending, ...inbox.done].map((row) => [row.id, row.tag]),
    );
    expect(tags.get(read)).toBe("read");
    expect(tags.get(refused)).toBe("refused");
    expect(tags.get(delivered)).toBe("decide");
    expect(tags.get(expired)).toBe("expired");
  });

  it("marks the read of open_message through the conditional mark that gates the content", async () => {
    // Until 05-03 the UPDATE that moves accepted to read was the last statement of openMessageStep
    // and its result was ignored; since then markTransmitted runs before any page is built and the
    // answer carries content only when it changed a row (UI-SPEC D52). The behaviour pinned here is
    // the end state of a reading; the race itself is proven in recall-semantics.test.ts.
    const { a, b } = await readerPair("p5-read-order");
    const { id } = await acceptedMessage(a, b, sampleBrief("CANARY-05-ORDER"));
    const opened = await openMessage(b.token, id);
    expect(opened.isError).toBe(false);
    const row = await env.DB.prepare(
      "SELECT state, read_at FROM message WHERE id = ?1",
    )
      .bind(id)
      .first<{ state: string; read_at: number | null }>();
    expect(row?.state).toBe("read");
    expect(row?.read_at).not.toBeNull();
  });
});

describe("the state lists the phase reads, from sqlite_master", () => {
  it("holds the message, notification, invitation and contact lists as the table says", async () => {
    expect(await tableSql("message")).toContain(
      "state IN ('delivered', 'accepted', 'refused', 'read', 'recalled', 'expired')",
    );
    const notification = await tableSql("notification");
    expect(notification).toContain(
      "kind IN ('message_received', 'contact_request', 'contact_confirmed', 'send_pending', 'skill_withdrawn')",
    );
    expect(notification).toContain(
      "state IN ('pending', 'sending', 'sent', 'failed', 'suppressed')",
    );
    expect(await tableSql("contact_invitation")).toContain(
      "state IN ('open', 'claimed', 'confirmed', 'declined', 'rejected', 'revoked', 'expired')",
    );
    expect(await tableSql("contact")).toContain(
      "status IN ('active', 'blocked', 'removed')",
    );
  });
});

describe("migration 0012_lifecycle", () => {
  it("is the twelfth migration, after 0011_notifications of phase 04.1 and before 0013_invitations of phase 6", () => {
    // Phase 6 (06-01) adds 0013_invitations after it and 06-09 adds 0014_pending_send_invitee,
    // phase 8 (08-01) adds 0015_reply_thread: this test pins the position of 0012 to 0015 and the
    // count, deliberately updated (the highest file is pinned by phase5-interfaces.test.ts and
    // phase8-interfaces.test.ts).
    // Phase 9 (09-02) adds 0016_skills and phase 10 (10-02) adds 0017_brief_comfort: the position of
    // the sixteenth and of the seventeenth and the count are pinned below.
    const names = migrations().map((migration) => migration.name);
    expect(names.slice(0, 12).at(-1)).toMatch(/^0012_lifecycle/);
    expect(names.slice(0, 12).at(-2)).toMatch(/^0011_notifications/);
    expect(names[12]).toMatch(/^0013_invitations/);
    expect(names[13]).toMatch(/^0014_pending_send_invitee/);
    expect(names[14]).toMatch(/^0015_reply_thread/);
    expect(names[15]).toMatch(/^0016_skills/);
    expect(names[16]).toMatch(/^0017_brief_comfort/);
    expect(names).toHaveLength(17);
  });

  it("adds a nullable status_at to contact and a nullable silenced_at to contact_invitation", async () => {
    const column = async (table: string, name: string) => {
      const columns = await env.DB.prepare(
        `SELECT name, type, "notnull" AS not_null FROM pragma_table_info('${table}')`,
      ).all<{ name: string; type: string; not_null: number }>();
      return columns.results.find((entry) => entry.name === name);
    };
    expect(await column("contact", "status_at")).toEqual({
      name: "status_at",
      type: "INTEGER",
      not_null: 0,
    });
    expect(await column("contact_invitation", "silenced_at")).toEqual({
      name: "silenced_at",
      type: "INTEGER",
      not_null: 0,
    });
  });

  it("backfills status_at from created_at for a contact the phase-3 confirmation path created", async () => {
    const inviter = await person("p5-conf-a", "Invitante Test");
    const invitee = await person("p5-conf-b", "Invitée Test");
    const { invitationPath } = await invitationOf(inviter);
    const claimed = await post(
      `${invitationPath}/accepter`,
      {},
      { cookie: invitee.cookie },
    );
    expect(claimed.status).toBe(303);
    const request = await env.DB.prepare(
      "SELECT id FROM contact_invitation WHERE inviter_id = ?1 AND state = 'claimed'",
    )
      .bind(inviter.id)
      .first<{ id: string }>();
    expect(request).not.toBeNull();
    const confirmed = await post(
      `/contacts/demandes/${request?.id}/confirmer`,
      {},
      { cookie: inviter.cookie },
    );
    expect(confirmed.status).toBe(303);
    // The phase-3 path writes no status_at: the rows are exactly what an older database holds
    // before the migration. The migration's own UPDATE sets them.
    const before = await env.DB.prepare(
      "SELECT created_at, status_at FROM contact WHERE owner_id IN (?1, ?2)",
    )
      .bind(inviter.id, invitee.id)
      .all<{ created_at: number; status_at: number | null }>();
    expect(before.results).toHaveLength(2);
    const backfill = migrations()
      .find((migration) => migration.name.startsWith("0012_lifecycle"))
      ?.queries.find((query) =>
        /UPDATE\s+contact\s+SET\s+status_at/i.test(query),
      );
    expect(backfill, "the backfill statement of the migration").toBeDefined();
    await env.DB.prepare(backfill as string).run();
    const after = await env.DB.prepare(
      "SELECT created_at, status_at FROM contact WHERE owner_id IN (?1, ?2)",
    )
      .bind(inviter.id, invitee.id)
      .all<{ created_at: number; status_at: number | null }>();
    for (const row of after.results) {
      expect(row.status_at).toBe(row.created_at);
    }
  });

  it("creates the three indexes the phase reads", async () => {
    const expected: Array<[string, string]> = [
      [
        "message_purge_idx",
        "message(state, expires_at) WHERE ciphertext IS NOT NULL",
      ],
      [
        "message_generation_idx",
        "message(sender_id, recipient_id, content_sha256, created_at)",
      ],
      ["contact_invitation_state_idx", "contact_invitation(state, expires_at)"],
    ];
    for (const [name, definition] of expected) {
      const row = await env.DB.prepare(
        "SELECT sql FROM sqlite_master WHERE type = 'index' AND name = ?1",
      )
        .bind(name)
        .first<{ sql: string }>();
      expect(row?.sql, name).toContain(definition);
    }
  });

  it("adds no column that holds a name, an address or a text", async () => {
    for (const table of ["contact", "contact_invitation"]) {
      const columns = await env.DB.prepare(
        `SELECT name FROM pragma_table_info('${table}')`,
      ).all<{ name: string }>();
      for (const { name } of columns.results) {
        expect(name, `${table}.${name}`).not.toMatch(/email|name|text|title/);
      }
    }
  });
});

describe("the log seam of phase 5", () => {
  it("knows the routes and the three events", () => {
    for (const route of [
      "/envois",
      "/envois/:id",
      "/envois/:id/:action",
      "/contacts/:id",
      "/contacts/:id/:action",
    ]) {
      expect(ROUTE_TEMPLATES, route).toContain(route);
    }
    for (const event of ["message_recall", "contact_change", "purge"]) {
      expect(LogEventSchema.safeParse({ event }).success, event).toBe(true);
    }
  });
});

describe("the stylesheet", () => {
  it("has exactly the phase-3 class set plus the phase-6 classes (phase 5 adds none)", async () => {
    // UI-SPEC « Component deltas »: phase 5 adds two icons and no CSS class.
    const response = await SELF.fetch(`${BASE}/assets/relay.css`);
    expect(response.status).toBe(200);
    // Compared with the one class-set definition (single definition since 07-01).
    expect(classSetOf(await response.text())).toEqual(CURRENT_CSS_CLASSES);
  });
});

describe("the pages phase 5 links to or from", () => {
  let a: Awaited<ReturnType<typeof accountWithClaude>>;
  beforeAll(async () => {
    a = await accountWithClaude("p5-pages", "Pages Owner");
  });

  it("serves /contacts and /appareils and /notifications to a signed-in account", async () => {
    for (const path of ["/contacts", "/appareils", "/notifications"]) {
      const { response, text } = await page(path, a.cookie);
      expect(response.status, path).toBe(200);
      expect(decode(text), path).toContain(env.PRODUCT_NAME);
    }
  });

  it("starts with no contact, no held send and no row in the phase-5 tables of this account", async () => {
    expect(await countRows("contact", "owner_id = ?1", [a.id])).toBe(0);
    expect(await countRows("pending_send", "user_id = ?1", [a.id])).toBe(0);
  });
});
