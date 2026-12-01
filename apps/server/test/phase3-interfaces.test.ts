// Wave 0 of phase 4: a typed, running proof that every phase-3 interface the phase builds on
// exists under the name and path recorded in the « Interface reconciliation » table of
// 04-01-SUMMARY.md, that the send use case can be prepared without writing and committed under
// a held-send guard, that the phase-4 tables exist, and that the stylesheet's class set is the
// one phase 3 left. Imports are by actual path, so typecheck fails if one disappears.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import {
  BRIEF_FIELD_LABELS,
  BRIEF_LIMITS,
  briefDigest,
  CANON_VERSION,
  canonicalBriefMarkdown,
  normaliseNewlines,
  validateBrief,
} from "@relay/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { isSameOriginPost, readSession } from "../src/auth/internal.ts";
import { safeNext } from "../src/auth/next-url.ts";
import {
  emitAllowed,
  installConsoleGuard,
  setConsoleSink,
} from "../src/console-guard.ts";
import { countSends } from "../src/core/credits.ts";
import {
  decideMessage,
  getRecipientView,
  listInbox,
  readAccepted,
} from "../src/core/messages.ts";
import {
  dispatchNotification,
  type NotificationKind,
  notificationId,
  notificationStatement,
} from "../src/core/notify.ts";
import {
  normaliseName,
  resolveContacts,
  safeLabel,
} from "../src/core/resolve-contact.ts";
import {
  commitSend,
  MESSAGE_TTL_MS,
  type PreparedSend,
  prepareSend,
  sendMessage,
} from "../src/core/send-message.ts";
import index from "../src/index.ts";
import { LogEventSchema, logEvent, ROUTE_TEMPLATES } from "../src/log.ts";
import { registerFindContactsTool } from "../src/mcp/tools/find-contacts.ts";
import { registerSendMessageTool } from "../src/mcp/tools/send-message.ts";
import { redirect, requireUser } from "../src/pages/contacts.tsx";
import { messageAcceptPost, messageGet } from "../src/pages/message.tsx";
import {
  CommandBlock,
  countInvisible,
  ListRow,
  markInvisible,
  Tag,
  UntrustedBlock,
  UntrustedInline,
} from "../src/ui/components.tsx";
import {
  fmtDay,
  fmtInt,
  fmtTime,
  plural,
  renderStatus,
} from "../src/ui/page.tsx";
import { rewrapPending, runVaultMaintenance } from "../src/vault/rewrap.ts";
import {
  keyringFromEnv,
  open,
  parseKeyring,
  rewrapKey,
  seal,
} from "../src/vault/vault.ts";
import { BASE, mcpRpc, signInTestUser } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  callTool,
  countRows,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import { freshEmail } from "./helpers/signin.ts";

// The sorted class selectors of /assets/relay.css when plan 04-01 ran. Phase 4 adds no CSS class
// (UI-SPEC « Component deltas »): this test fails if any later plan adds or drops one.
const PHASE3_CSS_CLASSES = [
  "account-email",
  "account-line",
  "account-name",
  "actions",
  "actions--pair",
  "alert",
  "alert--error",
  "alert--info",
  "alert--success",
  "alert--warn",
  "alert-body",
  "alert-lead",
  "alert-text",
  "btn",
  "btn--danger",
  "btn--danger-outline",
  "btn--link",
  "btn--primary",
  "btn--secondary",
  "caption",
  "card",
  "cmd",
  "cmd-block",
  "cmd-hint",
  "cmd-label",
  "consent",
  "consequences",
  "copyfield",
  "details",
  "details-body",
  "devices",
  "devices-head",
  "divider",
  "empty",
  "facts",
  "facts--figure",
  "facts--figures",
  "field",
  "field-message",
  "field-message--error",
  "flow-page",
  "flow-page--narrow",
  "flow-section",
  "form-page",
  "icon",
  "input",
  "input--code",
  "install",
  "install-head",
  "jump",
  "marker",
  "match",
  "nav",
  "prose",
  "row",
  "row-action",
  "row-main",
  "row-meta",
  "row-title",
  "rows",
  "scope-list",
  "shot",
  "site-footer",
  "site-header",
  "skip-link",
  "sr-only",
  "status",
  "step",
  "step--done",
  "step-main",
  "step-marker",
  "steps",
  "tabular",
  "tag",
  "tag--attention",
  "tag--neutral",
  "tag--ok",
  "untrusted",
  "untrusted--inline",
  "untrusted-heading",
  "untrusted-label",
  "untrusted-part",
  "untrusted-parts",
  "untrusted-text",
  "untrusted-who",
  "verify",
  "wordmark",
  "wrap",
];

// Class selectors of a stylesheet: comments, strings and url(...) removed first (a font file
// name is not a class), then every `.identifier`.
function classSetOf(css: string): string[] {
  const stripped = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/url\([^)]*\)/g, "")
    .replace(/"[^"]*"|'[^']*'/g, "");
  const classes = new Set<string>();
  for (const match of stripped.matchAll(/\.(-?[_a-zA-Z][_a-zA-Z0-9-]*)/g)) {
    if (match[1]) {
      classes.add(match[1]);
    }
  }
  return [...classes].sort();
}

interface User {
  id: string;
  email: string;
}

async function user(prefix: string): Promise<User> {
  const email = freshEmail(prefix);
  await signInTestUser(email, "Personne Test");
  const row = await env.DB.prepare('SELECT "id" FROM "user" WHERE "email" = ?1')
    .bind(email)
    .first<{ id: string }>();
  if (!row) {
    throw new Error("account not created");
  }
  return { id: row.id, email };
}

function tableSql(name: string): Promise<string> {
  return env.DB.prepare(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?1",
  )
    .bind(name)
    .first<{ sql: string }>()
    .then((row) => row?.sql ?? "");
}

function randomHex32(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

describe("phase-3 interfaces named in the reconciliation table", () => {
  it("exports each function under its actual name", () => {
    const functions = {
      briefDigest,
      canonicalBriefMarkdown,
      normaliseNewlines,
      validateBrief,
      installConsoleGuard,
      emitAllowed,
      setConsoleSink,
      logEvent,
      countSends,
      getRecipientView,
      decideMessage,
      readAccepted,
      listInbox,
      notificationId,
      notificationStatement,
      dispatchNotification,
      normaliseName,
      safeLabel,
      resolveContacts,
      sendMessage,
      prepareSend,
      commitSend,
      registerFindContactsTool,
      registerSendMessageTool,
      messageGet,
      messageAcceptPost,
      requireUser,
      redirect,
      readSession,
      isSameOriginPost,
      safeNext,
      renderStatus,
      fmtDay,
      fmtTime,
      fmtInt,
      plural,
      markInvisible,
      countInvisible,
      UntrustedBlock,
      UntrustedInline,
      ListRow,
      Tag,
      CommandBlock,
      parseKeyring,
      keyringFromEnv,
      seal,
      open,
      rewrapKey,
      rewrapPending,
      runVaultMaintenance,
    };
    for (const [name, value] of Object.entries(functions)) {
      expect(typeof value, name).toBe("function");
    }
    expect(MESSAGE_TTL_MS).toBe(30 * 24 * 3600 * 1000);
    expect(CANON_VERSION).toBe(1);
    expect(Object.keys(BRIEF_FIELD_LABELS).sort()).toEqual(
      Object.keys(BRIEF_LIMITS)
        .filter((key) => key !== "bodyTotal")
        .sort(),
    );
    expect(ROUTE_TEMPLATES).toContain("/messages/:id");
    expect(LogEventSchema.shape.event.options).toContain("message_send");
  });

  it("keeps the scheduled entry point that phase 4 shares", () => {
    expect(typeof index.scheduled).toBe("function");
    expect(typeof index.fetch).toBe("function");
  });

  it("reads the read state and the web-only acceptance from the schema", async () => {
    const sql = await tableSql("message");
    expect(sql).toMatch(/state IN \([^)]*'read'[^)]*\)/);
    expect(sql).toContain("accepted_at INTEGER");
    expect(sql).toContain("read_at INTEGER");
    expect(sql).toMatch(
      /accepted_via TEXT CHECK \(accepted_via IN \('web'\)\)/,
    );
  });

  it("lists the three phase-3 notification kinds and the fourth of plan 04-09", async () => {
    const sql = await tableSql("notification");
    const kinds = /kind IN \(([^)]*)\)/.exec(sql)?.[1] ?? "";
    expect(
      kinds
        .split(",")
        .map((kind) => kind.trim().replaceAll("'", ""))
        .sort(),
    ).toEqual(
      [
        "contact_confirmed",
        "contact_request",
        "message_received",
        "send_pending",
      ].sort(),
    );
    const typed: NotificationKind = "message_received";
    expect(typed).toBe("message_received");
  });

  it("seals and opens a payload under the subject pnd_ + 32 hex, and only that subject", async () => {
    const ring = await keyringFromEnv(env);
    const subject = `pnd_${randomHex32()}`;
    const sealed = await seal(ring, subject, '{"hello":"CANARY"}');
    expect(await open(ring, subject, sealed.ciphertext, sealed.wraps)).toBe(
      '{"hello":"CANARY"}',
    );
    await expect(
      open(ring, `pnd_${randomHex32()}`, sealed.ciphertext, sealed.wraps),
    ).rejects.toThrow();
  });

  it("lists find_contacts and send_message for a connected account", async () => {
    const account = await accountWithClaude("p4-iface-tools");
    const listed = await mcpRpc(
      account.token,
      { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
      { protocolVersion: "2025-06-18" },
    );
    const names = (
      (listed.body?.result?.tools ?? []) as { name: string }[]
    ).map((tool) => tool.name);
    expect(names).toContain("find_contacts");
    expect(names).toContain("send_message");
  });

  it("answers the fixed unknown-recipient refusal of send_message", async () => {
    const account = await accountWithClaude("p4-iface-refusal");
    const refused = await callTool(account.token, "send_message", {
      to: "personne-inconnue",
      ...sampleBrief(),
    });
    expect(refused.isError).toBe(true);
    expect(refused.text).toBe(
      "Aucun contact confirmé ne correspond à ce destinataire : rien n'a été envoyé.",
    );
  });
});

describe("the phase-4 tables", () => {
  it("creates read_taint with a user key and a source sender", async () => {
    const sql = await tableSql("read_taint");
    expect(sql).toContain("user_id TEXT PRIMARY KEY");
    expect(sql).toContain("tainted_until INTEGER NOT NULL");
    expect(sql).toContain("source_sender_id TEXT");
    expect(sql).not.toMatch(/grant/i);
  });

  it("creates pending_send with sealed payload columns and the dedupe index", async () => {
    const sql = await tableSql("pending_send");
    for (const column of [
      "recipient_contact_id",
      "content_sha256",
      "idem_key",
      "ciphertext BLOB",
      "wrap_ref",
      "wrap BLOB",
      "expires_at",
      "message_id",
      "source_sender_id",
    ]) {
      expect(sql, column).toContain(column);
    }
    expect(sql).not.toMatch(/grant/i);
    const index = await env.DB.prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'pending_send_dedupe'",
    ).first<{ sql: string }>();
    expect(index?.sql).toMatch(/UNIQUE INDEX/);
    expect(index?.sql).toContain("WHERE status = 'pending'");
  });
});

describe("the stylesheet", () => {
  it("has exactly the phase-3 class set (phase 4 adds no class)", async () => {
    const response = await SELF.fetch(`${BASE}/assets/relay.css`);
    expect(response.status).toBe(200);
    expect(classSetOf(await response.text())).toEqual(PHASE3_CSS_CLASSES);
  });
});

describe("prepareSend and commitSend", () => {
  let alice: User;
  let bruno: User;
  let carole: User;

  beforeAll(async () => {
    alice = await user("p4-seam-a");
    bruno = await user("p4-seam-b");
    carole = await user("p4-seam-c");
    await insertContactPair(alice.id, bruno.id);
    await insertContactPair(alice.id, carole.id);
  });

  async function deps(senderId: string) {
    return { db: env.DB, ring: await keyringFromEnv(env), senderId };
  }

  function input(to: string, canary: string) {
    const raw = sampleBrief(canary);
    return {
      to,
      brief: {
        title: raw.title as string,
        objective: raw.objective as string,
        context: raw.context as string,
        decisions: raw.decisions as string,
        constraints: raw.constraints as string,
        openQuestions: raw.open_questions as string,
      },
    };
  }

  it("prepares without writing, commits one message, and repeats as a duplicate", async () => {
    const d = await deps(alice.id);
    const request = input(bruno.email, "SEAM-ONE");
    const before = await countRows("message", "sender_id = ?1", [alice.id]);

    const prepared = await prepareSend(d, request);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }
    expect(prepared.prepared.existing).toBeNull();
    expect(prepared.prepared.messageId).toMatch(/^msg_[A-Za-z0-9_-]{22}$/);
    expect(prepared.prepared.recipient.userId).toBe(bruno.id);
    expect(await countRows("message", "sender_id = ?1", [alice.id])).toBe(
      before,
    );

    const committed = await commitSend(d, prepared.prepared);
    expect(committed.ok).toBe(true);
    if (!committed.ok) {
      return;
    }
    expect(committed.status).toBe("sent");
    expect(committed.receipt.messageId).toBe(prepared.prepared.messageId);
    expect(committed.receipt.sha256).toBe(prepared.prepared.digest.sha256);

    // sendMessage is prepare then commit: the same input is now the stored send.
    const again = await sendMessage(d, request);
    expect(again.ok).toBe(true);
    if (again.ok) {
      expect(again.status).toBe("duplicate");
      expect(again.receipt).toEqual(committed.receipt);
    }

    // A second prepare knows the send exists and writes nothing.
    const second = await prepareSend(d, request);
    expect(second.ok).toBe(true);
    if (second.ok) {
      expect(second.prepared.existing).toEqual(committed.receipt);
    }
    expect(await countRows("message", "sender_id = ?1", [alice.id])).toBe(
      before + 1,
    );
    expect(
      await countRows("credit_ledger", "ref_id = ?1", [
        committed.receipt.messageId,
      ]),
    ).toBe(1);
  });

  it("keeps the phase-3 refusals before any write", async () => {
    const d = await deps(alice.id);
    const unknown = await prepareSend(d, input("nobody-here", "SEAM-REFUSE"));
    expect(unknown).toEqual({ ok: false, reason: "unknown_recipient" });
    const invalid = await prepareSend(d, {
      ...input(bruno.email, "SEAM-REFUSE"),
      brief: { ...input(bruno.email, "").brief, title: "" },
    });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.reason).toBe("invalid");
    }
  });

  async function prepared(
    senderId: string,
    to: string,
    canary: string,
  ): Promise<PreparedSend> {
    const result = await prepareSend(await deps(senderId), input(to, canary));
    if (!result.ok) {
      throw new Error("prepareSend refused");
    }
    return result.prepared;
  }

  async function insertPending(
    p: PreparedSend,
    over: { status?: string; expiresAt?: number } = {},
  ): Promise<string> {
    const id = randomHex32();
    const now = Date.now();
    await env.DB.prepare(
      `INSERT INTO pending_send
         (id, user_id, recipient_id, recipient_contact_id, content_sha256, size_chars,
          idem_key, ciphertext, wrap_ref, wrap, created_at, expires_at, status)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7, 't1', ?7, ?8, ?9, ?10)`,
    )
      .bind(
        id,
        p.senderId,
        p.recipient.userId,
        p.recipient.contactId,
        p.digest.sha256,
        p.digest.sizeChars,
        new Uint8Array([1, 2, 3]).buffer,
        now,
        over.expiresAt ?? now + 30 * 60 * 1000,
        over.status ?? "pending",
      )
      .run();
    return id;
  }

  it("commits a held send and confirms its pending request in one transaction", async () => {
    const d = await deps(alice.id);
    const p = await prepared(alice.id, carole.email, "SEAM-HELD");
    const pendingId = await insertPending(p);

    const sent = await commitSend(d, p, { heldSend: { pendingId } });
    expect(sent.ok).toBe(true);
    if (sent.ok) {
      expect(sent.status).toBe("sent");
    }
    const row = await env.DB.prepare(
      "SELECT status, message_id, ciphertext, wrap, wrap_ref, decided_at FROM pending_send WHERE id = ?1",
    )
      .bind(pendingId)
      .first<Record<string, unknown>>();
    expect(row?.status).toBe("confirmed");
    expect(row?.message_id).toBe(p.messageId);
    expect(row?.ciphertext).toBeNull();
    expect(row?.wrap).toBeNull();
    expect(row?.wrap_ref).toBeNull();
    expect(row?.decided_at).toBeTypeOf("number");
    expect(await countRows("message", "id = ?1", [p.messageId])).toBe(1);

    // The same confirmation again: the request is closed, nothing more is written.
    const again = await commitSend(d, p, { heldSend: { pendingId } });
    expect(again).toEqual({ ok: false, reason: "held_send_closed" });
    expect(await countRows("message", "id = ?1", [p.messageId])).toBe(1);
    expect(await countRows("credit_ledger", "ref_id = ?1", [p.messageId])).toBe(
      1,
    );
  });

  for (const closed of ["refused", "expired", "past"] as const) {
    it(`writes nothing for a held send whose request is ${closed}`, async () => {
      const d = await deps(alice.id);
      const p = await prepared(alice.id, bruno.email, `SEAM-CLOSED-${closed}`);
      const pendingId = await insertPending(
        p,
        closed === "past"
          ? { expiresAt: Date.now() - 1000 }
          : { status: closed },
      );
      const result = await commitSend(d, p, { heldSend: { pendingId } });
      expect(result).toEqual({ ok: false, reason: "held_send_closed" });
      expect(await countRows("message", "id = ?1", [p.messageId])).toBe(0);
      expect(
        await countRows("message_key", "message_id = ?1", [p.messageId]),
      ).toBe(0);
      expect(
        await countRows("credit_ledger", "ref_id = ?1", [p.messageId]),
      ).toBe(0);
      expect(
        await countRows("notification", "ref_id = ?1", [p.messageId]),
      ).toBe(0);
      const row = await env.DB.prepare(
        "SELECT status, message_id FROM pending_send WHERE id = ?1",
      )
        .bind(pendingId)
        .first<{ status: string; message_id: string | null }>();
      expect(row?.message_id).toBeNull();
      expect(row?.status).toBe(closed === "past" ? "pending" : closed);
    });
  }

  it("never confirms a pending request of another user", async () => {
    const d = await deps(alice.id);
    const p = await prepared(alice.id, bruno.email, "SEAM-FOREIGN");
    const foreign = await insertPending({ ...p, senderId: carole.id });
    const result = await commitSend(d, p, { heldSend: { pendingId: foreign } });
    expect(result).toEqual({ ok: false, reason: "held_send_closed" });
    expect(await countRows("message", "id = ?1", [p.messageId])).toBe(0);
  });
});
