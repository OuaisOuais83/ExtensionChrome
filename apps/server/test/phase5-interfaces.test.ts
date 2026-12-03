// Wave 0 of phase 6 (plan 06-01): a typed, running proof that every phase-3, phase-4, phase-04.1 and
// phase-5 interface the invitation phase calls exists under the name and path recorded in the
// « Interface reconciliation » table of 06-01-SUMMARY.md, together with the as-built facts the later
// plans of the phase depend on (the pending_send DDL and its inbound keys, the canonical digest of a
// brief, the wraps a seal returns, the bucket helper, the send_message surface, the closed state
// lists). Imports are by actual path, so typecheck fails if one disappears. The file keeps the name
// the phase-6 plans use; the phase-4 file pins phases 3, 4 and 04.1, this one pins phase 5 and the
// phase-6 schema of migration 0013.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import {
  briefDigest,
  CANON_VERSION,
  canonicalBriefMarkdown,
  validateBrief,
} from "@relay/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { isSameOriginPost, readSession } from "../src/auth/internal.ts";
import { safeNext } from "../src/auth/next-url.ts";
import {
  CONTACT_ID_PATTERN,
  confirmRequest,
  contactFromInvitation,
  endContact,
  getContactForOwner,
  hashToken,
  INVITATION_ID_PATTERN,
  INVITATION_OPEN_MAX,
  INVITATION_TTL_DAYS,
  openInvitationsCount,
  rejectRequest,
  TOKEN_PATTERN,
  unblockContact,
} from "../src/core/contacts.ts";
import { countSends } from "../src/core/credits.ts";
import {
  effectiveState,
  isRecallable,
  MESSAGE_ID_PATTERN,
} from "../src/core/message-state.ts";
import { AWAITING_DECISION, markTransmitted } from "../src/core/messages.ts";
import { retryStuckNotifications } from "../src/core/notify.ts";
import {
  getPendingView,
  openPending,
  PENDING_TTL_MS,
  runEgressMaintenance,
} from "../src/core/policy/egress.ts";
import {
  admitBucket,
  admitSend,
  LIMITS,
  releaseBucket,
  windowStart,
} from "../src/core/policy/limits.ts";
import { safeLabel } from "../src/core/resolve-contact.ts";
import {
  expireUnconfirmedClaims,
  purgeClosedMessages,
  RETENTION_BATCH,
} from "../src/core/retention.ts";
import { MESSAGE_TTL_MS } from "../src/core/send-message.ts";
import {
  getSentView,
  listSent,
  recallMessage,
  SENT_PAGE_SIZE,
} from "../src/core/sent.ts";
import { buildContactRequestMail } from "../src/email/notifications.ts";
import { logEvent, ROUTE_TEMPLATES } from "../src/log.ts";
import {
  listSentForModel,
  registerListSentTool,
} from "../src/mcp/tools/list-sent.ts";
import { registerSendMessageTool } from "../src/mcp/tools/send-message.ts";
import { confirmerGet, confirmerSendPost } from "../src/pages/confirmer.tsx";
import {
  CodePage,
  connexionCodePost,
  connexionGet,
} from "../src/pages/connexion.tsx";
import {
  contactBlockPost,
  contactDeletePost,
  contactGet,
  contactUnblockPost,
} from "../src/pages/contact-manage.tsx";
import {
  contactRequestConfirmPost,
  contactRequestGet,
  contactRequestRefusePost,
} from "../src/pages/contact-request.tsx";
import { envoiGet, envoisGet, rappelerPost } from "../src/pages/envois.tsx";
import { envoisEnAttenteGet } from "../src/pages/envois-en-attente.tsx";
import {
  claudeCodeCommand,
  INSTALL_STEPS,
  installLink,
} from "../src/pages/installer.tsx";
import {
  EMPTY_SENT_TEXT,
  listSentText,
  sentStatePhrase,
} from "../src/read/model-text.ts";
import { currentConnectedCount } from "../src/ui/nav-context.ts";
import { NAV_ITEMS, renderStatus } from "../src/ui/page.tsx";
import { rewrapPending } from "../src/vault/rewrap.ts";
import { keyringFromEnv, open, rewrapKey, seal } from "../src/vault/vault.ts";
import { CURRENT_CSS_CLASSES, classSetOf } from "./helpers/css-classes.ts";
import { BASE, mcpRpc } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  callTool,
  countRows,
  sampleBrief,
  sha256Hex,
} from "./helpers/phase3.ts";
import { person } from "./helpers/phase3-journey.ts";
import {
  becomeContacts,
  claim,
  contactIdOf,
  endContactOnWeb,
  invitationFor,
  invitationRow,
  keyCount,
  messageRow,
  recallOnWeb,
  sendBrief,
} from "./helpers/phase5.ts";
import { decode, page } from "./helpers/signin.ts";
import golden from "./tool-surface.golden.json";

function tableSql(name: string): Promise<string> {
  return env.DB.prepare(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?1",
  )
    .bind(name)
    .first<{ sql: string }>()
    .then((row) => row?.sql ?? "");
}

function indexSql(name: string): Promise<string> {
  return env.DB.prepare(
    "SELECT sql FROM sqlite_master WHERE type = 'index' AND name = ?1",
  )
    .bind(name)
    .first<{ sql: string }>()
    .then((row) => row?.sql ?? "");
}

function blob(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

describe("phase-3, phase-4, phase-04.1 and phase-5 interfaces named in the reconciliation table", () => {
  it("exports each function under its actual name", () => {
    const functions = {
      // phase 3 core still called by phase 6
      hashToken,
      openInvitationsCount,
      confirmRequest,
      rejectRequest,
      contactFromInvitation,
      countSends,
      safeLabel,
      keyringFromEnv,
      seal,
      open,
      rewrapKey,
      rewrapPending,
      buildContactRequestMail,
      installLink,
      claudeCodeCommand,
      // phase 4
      admitBucket,
      releaseBucket,
      admitSend,
      windowStart,
      getPendingView,
      openPending,
      runEgressMaintenance,
      confirmerGet,
      confirmerSendPost,
      envoisEnAttenteGet,
      // phase 04.1 and phase 5
      effectiveState,
      isRecallable,
      listSent,
      getSentView,
      recallMessage,
      markTransmitted,
      purgeClosedMessages,
      expireUnconfirmedClaims,
      retryStuckNotifications,
      endContact,
      unblockContact,
      getContactForOwner,
      listSentForModel,
      registerListSentTool,
      registerSendMessageTool,
      listSentText,
      sentStatePhrase,
      envoisGet,
      envoiGet,
      rappelerPost,
      contactGet,
      contactDeletePost,
      contactBlockPost,
      contactUnblockPost,
      contactRequestGet,
      contactRequestConfirmPost,
      contactRequestRefusePost,
      connexionGet,
      connexionCodePost,
      CodePage,
      currentConnectedCount,
      renderStatus,
      safeNext,
      isSameOriginPost,
      readSession,
      logEvent,
      // shared brief seam (packages/shared)
      validateBrief,
      canonicalBriefMarkdown,
      briefDigest,
      // test helpers phase 6 reuses
      accountWithClaude,
      callTool,
      person,
      sendBrief,
      recallOnWeb,
      endContactOnWeb,
      contactIdOf,
      becomeContacts,
      invitationFor,
      messageRow,
      keyCount,
      sha256Hex,
      mcpRpc,
    };
    for (const [name, value] of Object.entries(functions)) {
      expect(typeof value, name).toBe("function");
    }
  });

  it("keeps the constants and patterns the phase reads", () => {
    expect(MESSAGE_TTL_MS).toBe(30 * 24 * 3600 * 1000);
    expect(PENDING_TTL_MS).toBe(30 * 60 * 1000);
    expect(RETENTION_BATCH).toBe(500);
    expect(SENT_PAGE_SIZE).toBe(50);
    expect(INVITATION_TTL_DAYS).toBe(7);
    expect(INVITATION_OPEN_MAX).toBe(10);
    expect(CANON_VERSION).toBe(1);
    expect(EMPTY_SENT_TEXT).toBe("Aucun message envoyé.");
    expect(AWAITING_DECISION).toContain("m.state = 'delivered'");
    // The phase-3 token is 43 base64url characters; phase 6 derives its own 40 hexadecimal ones.
    expect(TOKEN_PATTERN.test("a".repeat(43))).toBe(true);
    expect(TOKEN_PATTERN.test("a".repeat(40))).toBe(false);
    expect(INVITATION_ID_PATTERN.test(`inv_${"A".repeat(22)}`)).toBe(true);
    expect(CONTACT_ID_PATTERN.test(`ct_${"A".repeat(22)}`)).toBe(true);
    expect(MESSAGE_ID_PATTERN.test(`msg_${"A".repeat(22)}`)).toBe(true);
    expect(LIMITS.waitingPerRecipient).toBe(5);
    expect(LIMITS.sendsPerHour).toBe(10);
    expect(LIMITS.sendsPerDay).toBe(30);
    expect(LIMITS.distinctRecipientsPerDay).toBe(10);
    expect(LIMITS.sendsPerRecipientPerDay).toBe(10);
    expect(INSTALL_STEPS.length).toBeGreaterThan(0);
    expect(NAV_ITEMS.map((item) => item.key)).toContain("envoyes");
  });

  it("builds the install link and command from the configuration only", () => {
    const link = installLink(env);
    expect(link).toContain("https://claude.ai/customize/connectors");
    expect(link).toContain(encodeURIComponent(`${env.PUBLIC_BASE_URL}/mcp`));
    expect(link).toContain(encodeURIComponent(env.PRODUCT_NAME));
    expect(claudeCodeCommand(env)).toContain(`${env.PUBLIC_BASE_URL}/mcp`);
  });

  it("knows the routes the sender and contact pages of phase 5 answer on", () => {
    for (const route of [
      "/envois",
      "/envois/:id",
      "/envois/:id/:action",
      "/contacts/:id",
      "/contacts/:id/:action",
      "/connexion/code",
      "/bienvenue",
    ]) {
      expect(ROUTE_TEMPLATES, route).toContain(route);
    }
    // Phase 6 added its log seam (06-02): its templates sit next to the phase-5 ones.
    expect(ROUTE_TEMPLATES).toContain("/i/:token");
  });

  it("runs the hourly egress maintenance on a database that holds nothing to do", async () => {
    await expect(
      runEgressMaintenance(env.DB, Date.now()),
    ).resolves.toBeUndefined();
  });
});

describe("the closed state lists phase 6 extends, from sqlite_master", () => {
  it("holds the message, notification, invitation and contact lists as the tables say", async () => {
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

  it("has a nullable silenced_at on contact_invitation and a nullable status_at on contact", async () => {
    const column = async (table: string, name: string) => {
      const columns = await env.DB.prepare(
        `SELECT name, type, "notnull" AS not_null FROM pragma_table_info('${table}')`,
      ).all<{ name: string; type: string; not_null: number }>();
      return columns.results.find((entry) => entry.name === name);
    };
    expect(await column("contact_invitation", "silenced_at")).toEqual({
      name: "silenced_at",
      type: "INTEGER",
      not_null: 0,
    });
    expect(await column("contact", "status_at")).toEqual({
      name: "status_at",
      type: "INTEGER",
      not_null: 0,
    });
  });
});

describe("pending_send as built (read by 06-09 before its rebuild)", () => {
  it("is the migration 0007 table, rebuilt only by 0014_pending_send_invitee", async () => {
    // 06-09 rebuilt the table on purpose: the as-built DDL is read from the 0007 file, and the live
    // table (invite-egress.test.ts) is proven against the 0014 file.
    const migration = (
      env as unknown as {
        TEST_MIGRATIONS: { name: string; queries: string[] }[];
      }
    ).TEST_MIGRATIONS.find((entry) =>
      entry.name.startsWith("0007_read_guards"),
    );
    const sql = (migration?.queries ?? []).join("\n");
    expect(sql).toContain(
      'recipient_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE',
    );
    expect(sql).toContain("recipient_contact_id TEXT NOT NULL");
    expect(sql).toContain("content_sha256 TEXT NOT NULL");
    expect(sql).toContain("idem_key TEXT");
    expect(sql).toContain("ciphertext BLOB");
    expect(sql).toContain("wrap_ref TEXT");
    expect(sql).toContain("wrap BLOB");
    expect(sql).toContain(
      "status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'refused', 'expired'))",
    );
    expect(sql).toContain("message_id TEXT");
    expect(sql).toContain("source_sender_id TEXT");
    expect(await indexSql("pending_send_dedupe")).toContain(
      "pending_send(user_id, recipient_id, content_sha256) WHERE status = 'pending'",
    );
    expect(await indexSql("pending_send_user")).toContain(
      "pending_send(user_id, status, created_at)",
    );
  });

  it("has no table that declares a foreign key to it (a rebuild cannot orphan a row)", async () => {
    const tables = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
    ).all<{ name: string }>();
    expect(tables.results.length).toBeGreaterThan(10);
    const inbound: string[] = [];
    for (const { name } of tables.results) {
      const keys = await env.DB.prepare(
        `SELECT "table" AS target FROM pragma_foreign_key_list('${name}')`,
      ).all<{ target: string }>();
      if (keys.results.some((key) => key.target === "pending_send")) {
        inbound.push(name);
      }
    }
    expect(inbound).toEqual([]);
  });
});

describe("the seams a held invitation brief is built from", () => {
  it("turns a validated brief into its canonical text and digest without any recipient", async () => {
    const checked = validateBrief({
      title: "Lancement du site",
      objective: "Mettre en ligne la page d'accueil",
      context: "Le client attend une première version.\r\nLe budget est fixé",
      decisions: "Hébergement statique choisi",
      constraints: "Livraison avant vendredi",
      openQuestions: "Quel nom de domaine ?",
    });
    expect(checked.ok).toBe(true);
    if (!checked.ok) {
      return;
    }
    const canonical = canonicalBriefMarkdown(checked.brief);
    // The newline-normalised brief is the one that is hashed.
    expect(canonical).not.toContain("\r");
    expect(canonical.startsWith("# Lancement du site\n")).toBe(true);
    const digest = await briefDigest(canonical);
    expect(digest.sha256).toBe(await sha256Hex(canonical));
    expect(digest.sizeChars).toBe([...canonical].length);
    expect(digest.sizeBytes).toBe(new TextEncoder().encode(canonical).length);
    expect(Object.keys(digest).sort()).toEqual([
      "sha256",
      "sizeBytes",
      "sizeChars",
    ]);
  });

  it("seals under a message id and returns one kms wrap that opens only under that id", async () => {
    const ring = await keyringFromEnv(env);
    const messageId = `msg_${"Q".repeat(22)}`;
    const text = JSON.stringify({ v: CANON_VERSION, title: "CANARY-06-SEAL" });
    const sealed = await seal(ring, messageId, text);
    expect(sealed.wraps).toHaveLength(1);
    const [wrap] = sealed.wraps;
    expect(wrap?.kind).toBe("kms");
    expect(wrap?.keyRef).toBe(ring.current);
    expect(sealed.ciphertext.length).toBeGreaterThan(12);
    expect(await open(ring, messageId, sealed.ciphertext, sealed.wraps)).toBe(
      text,
    );
    await expect(
      open(ring, `msg_${"R".repeat(22)}`, sealed.ciphertext, sealed.wraps),
    ).rejects.toThrow("vault_open_failed");
    // The wrap and the ciphertext travel as two BLOBs; D1 binds an ArrayBuffer.
    expect(blob(sealed.ciphertext).byteLength).toBe(sealed.ciphertext.length);
  });

  it("admits and releases any bucket key through admitBucket (per-IP keys of 06-04)", async () => {
    const key = `inv_ip:${"a".repeat(32)}`;
    const start = windowStart(Date.now(), "minute");
    expect(await admitBucket(env.DB, key, start, 2)).toBe(1);
    expect(await admitBucket(env.DB, key, start, 2)).toBe(2);
    expect(await admitBucket(env.DB, key, start, 2)).toBeNull();
    await releaseBucket(env.DB, key, start);
    expect(await admitBucket(env.DB, key, start, 2)).toBe(2);
    // The column is free text: only (key, window_start) is the primary key.
    expect(await tableSql("rate_bucket")).toContain("key TEXT NOT NULL");
  });
});

describe("the send_message and tools/list surface as built", () => {
  let owner: Awaited<ReturnType<typeof accountWithClaude>>;
  beforeAll(async () => {
    owner = await accountWithClaude("p6-surface", "Surface Owner");
  });

  it("pins the production tools/list: thirteen tools (get_brief_template, send_brief_version and send_to_list joined in phase 10), send_message without any e-mail parameter", async () => {
    const listed = await mcpRpc(
      owner.token,
      { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
      { protocolVersion: "2025-06-18" },
    );
    expect(listed.status).toBe(200);
    const names = ((listed.body?.result?.tools ?? []) as { name: string }[])
      .map((tool) => tool.name)
      .filter(
        (name) => !["markdown_image_probe", "measure_text"].includes(name),
      )
      .sort();
    expect(names).toEqual(golden.map((tool) => tool.name).sort());
    expect(names).toHaveLength(13);
    const send = golden.find((tool) => tool.name === "send_message");
    const input = send?.inputSchema as unknown as {
      properties: Record<string, unknown>;
      required: string[];
    };
    expect(Object.keys(input.properties).sort()).toEqual([
      "actions",
      "constraints",
      "context",
      "decisions",
      "idempotency_key",
      "objective",
      "open_questions",
      "read_once",
      "template",
      "title",
      "to",
    ]);
    expect(input.required.sort()).toEqual([
      "constraints",
      "context",
      "decisions",
      "objective",
      "open_questions",
      "title",
      "to",
    ]);
    const output = send?.outputSchema as unknown as {
      properties: Record<string, { enum?: string[] }>;
      required: string[];
    };
    expect(output.properties.status?.enum).toEqual([
      "sent",
      "duplicate",
      "pending",
    ]);
    // The receipt fields the phase-6 flag-on variant relaxes (06-07): required today.
    expect(output.required.sort()).toEqual([
      "recipient",
      "sha256",
      "sizeBytes",
      "sizeChars",
      "status",
    ]);
  });

  it("refuses an unknown recipient with the fixed sentence the invitation path must keep for a name that matches nobody", async () => {
    // A name, not an address: an unknown address takes the invitation path since plan 06-03.
    const refused = await callTool(owner.token, "send_message", {
      to: "Personne Inconnue",
      ...sampleBrief("CANARY-06-UNKNOWN"),
    });
    expect(refused.isError).toBe(true);
    expect(refused.blocks[0]).toBe(
      "Aucun contact confirmé ne correspond à ce destinataire : rien n'a été envoyé.",
    );
    expect(refused.text).not.toContain("CANARY-06-UNKNOWN");
  });
});

describe("the sender, claim and block behaviour phase 6 builds on", () => {
  it("recalls a sent message on the web and erases content and wrap in one batch", async () => {
    const a = await accountWithClaude("p6-send-a", "Envoyeur Six");
    const b = await person("p6-send-b", "Receveuse Six");
    await becomeContacts(a, b);
    const sent = await sendBrief(a, b.email, "CANARY-06-RECALL");
    expect(await keyCount(sent.id)).toBe(1);
    expect((await messageRow(sent.id))?.state).toBe("delivered");
    const recalled = await recallOnWeb(a, sent.id);
    expect(recalled.status).toBe(303);
    expect(await keyCount(sent.id)).toBe(0);
    const after = await messageRow(sent.id);
    expect(after?.state).toBe("recalled");
    expect(after?.ciphertext).toBeNull();
  });

  it("stores a claim by a blocked person silenced and counts the link like an unanswered one", async () => {
    const owner = await person("p6-silence-a", "Inviteur Six");
    const blocked = await person("p6-silence-b", "Reclamant Six");
    await becomeContacts(owner, blocked);
    const ct = await contactIdOf(owner.id, blocked.id);
    expect((await endContactOnWeb(owner, ct, "bloquer")).status).toBe(303);
    const link = await invitationFor(owner);
    const opened = await openInvitationsCount(env.DB, owner.id, Date.now());
    expect((await claim(blocked, link.path)).status).toBe(303);
    const row = await invitationRow(link.id);
    expect(row?.state).toBe("claimed");
    expect(row?.silenced_at).not.toBeNull();
    // A silenced claim still counts toward the open links (it looks unanswered to the blocker).
    expect(await openInvitationsCount(env.DB, owner.id, Date.now())).toBe(
      opened,
    );
  });
});

describe("migration numbering seen from phase 6", () => {
  it("numbers the invitation schema 0013 and the held-invitation rebuild 0014, after 0011_notifications and 0012_lifecycle", () => {
    const migrations = (
      env as unknown as {
        TEST_MIGRATIONS: { name: string; queries: string[] }[];
      }
    ).TEST_MIGRATIONS.map((migration) => migration.name).sort();
    // Phase 8 (08-01) adds 0015_reply_thread, phase 9 (09-02) adds 0016_skills and phase 10 (10-02)
    // adds 0017_brief_comfort after them: the order is pinned from the end of the list, shifted by
    // three.
    expect(migrations).toHaveLength(17);
    expect(migrations.at(-1)).toMatch(/^0017_brief_comfort/);
    expect(migrations.at(-2)).toMatch(/^0016_skills/);
    expect(migrations.at(-3)).toMatch(/^0015_reply_thread/);
    expect(migrations.at(-4)).toMatch(/^0014_pending_send_invitee/);
    expect(migrations.at(-5)).toMatch(/^0013_invitations/);
    expect(migrations.at(-6)).toMatch(/^0012_lifecycle/);
    expect(migrations.at(-7)).toMatch(/^0011_notifications/);
  });
});

describe("the phase-6 schema of migration 0013_invitations", () => {
  it("creates brief_invitation, invitation_suppression and invitation_report", async () => {
    for (const name of [
      "brief_invitation",
      "invitation_suppression",
      "invitation_report",
    ]) {
      const row = await env.DB.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?1",
      )
        .bind(name)
        .first<{ name: string }>();
      expect(row?.name, name).toBe(name);
    }
  });
});

describe("the stylesheet", () => {
  it("has exactly the phase-3 class set plus the phase-6 classes (.input--invite-code, .choices, .choice, .choice-text)", async () => {
    const response = await SELF.fetch(`${BASE}/assets/relay.css`);
    expect(response.status).toBe(200);
    // Compared with the one class-set definition (single definition since 07-01).
    expect(classSetOf(await response.text())).toEqual(CURRENT_CSS_CLASSES);
  });
});

describe("pages phase 6 slots into", () => {
  let a: Awaited<ReturnType<typeof accountWithClaude>>;
  beforeAll(async () => {
    a = await accountWithClaude("p6-pages", "Pages Owner");
  });

  it("serves the phase-5 pages to a signed-in account", async () => {
    for (const path of [
      "/contacts",
      "/envois",
      "/envois-en-attente",
      "/appareils",
      "/securite",
    ]) {
      const { response, text } = await page(path, a.cookie);
      expect(response.status, path).toBe(200);
      expect(decode(text), path).toContain(env.PRODUCT_NAME);
    }
  });

  it("starts with no row in the phase-3 and phase-4 tables of this account", async () => {
    expect(await countRows("contact", "owner_id = ?1", [a.id])).toBe(0);
    expect(await countRows("pending_send", "user_id = ?1", [a.id])).toBe(0);
    expect(MESSAGE_TTL_MS).toBeGreaterThan(0);
  });
});
