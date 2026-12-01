// list_sent (plan 05-04, SEND-04, UI-SPEC P31, D38, D40, D54): « où en sont mes envois ? ». The
// list is server metadata only, built from the same rows and effective states as the web page
// /envois (core/sent.ts listSent). No title, no preview, no text for any state: no query here
// selects the payload column. The recipient's chosen name appears only through safeDisplayName, in
// its labelled sentence, and only while the recipient is an active contact.
//
// The tool writes nothing and records no read taint (same rule as list_inbox, decision A8). It also
// has no way to act: recall, delete, block and unblock stay on the web (D40). Through the wrapper it
// gets the pending-count line like every tool; that line concerns the user's RECEIVED messages, and
// the handler signals no id, so a sent message is never stamped.
import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { resolveAccount } from "../../auth/account.ts";
import { MESSAGE_ID_PATTERN } from "../../core/message-state.ts";
import { listSent, type SentRow } from "../../core/sent.ts";
import {
  EMPTY_SENT_TEXT,
  LIST_SENT_FAILED_TEXT,
  listSentText,
  UNKNOWN_ACCOUNT_TEXT,
} from "../../read/model-text.ts";
import {
  type RelayToolContext,
  registerRelayTool,
  type ToolStep,
} from "../register.ts";

export interface ListSentDeps {
  db: D1Database;
  userId: string;
  now: number;
  // PUBLIC_BASE_URL without a trailing slash.
  base: string;
}

const Timestamp = z.number().int().positive();

// Every field is parsed before it is rendered: a row that does not look like what the server wrote
// is left out rather than shown. The date that a state's phrase prints must be there.
const RowSchema = z
  .strictObject({
    id: z.string().regex(MESSAGE_ID_PATTERN),
    recipientEmail: z.email().max(254),
    recipientName: z.string().nullable(),
    recipientActive: z.boolean(),
    state: z.enum([
      "delivered",
      "accepted",
      "read",
      "refused",
      "recalled",
      "expired",
    ]),
    createdAt: Timestamp,
    sizeChars: z.number().int().positive(),
    acceptedAt: Timestamp.nullable(),
    refusedAt: Timestamp.nullable(),
    readAt: Timestamp.nullable(),
    recalledAt: Timestamp.nullable(),
    expiresAt: Timestamp,
    recallable: z.boolean(),
  })
  .refine((row) => {
    switch (row.state) {
      case "accepted":
        return row.acceptedAt !== null;
      case "read":
        return row.readAt !== null;
      case "refused":
        return row.refusedAt !== null;
      case "recalled":
        return row.recalledAt !== null;
      default:
        return true;
    }
  });

function plain(text: string): ToolStep {
  return {
    outcome: "ok",
    result: { content: [{ type: "text" as const, text }] },
    // No received message is shown here, so none is stamped (UI-SPEC D54, plan 04.1).
    signalled: [],
  };
}

function failure(text: string, outcome: ToolStep["outcome"]): ToolStep {
  return {
    outcome,
    result: { isError: true, content: [{ type: "text" as const, text }] },
  };
}

function pick(row: SentRow): unknown {
  // The receipt digest is not part of the answer.
  const { contentSha256: _digest, ...shown } = row;
  return shown;
}

export async function listSentForModel(
  deps: ListSentDeps,
): Promise<CallToolResult> {
  return (await listSentStep(deps)).result;
}

// The same answer with the outcome that the wrapper logs.
export async function listSentStep(deps: ListSentDeps): Promise<ToolStep> {
  const { db, userId, now } = deps;
  // The sender is in the WHERE of both reads: another user's messages match nothing.
  const [list, counted] = await Promise.all([
    listSent(db, userId, now),
    db
      .prepare("SELECT COUNT(*) AS n FROM message WHERE sender_id = ?1")
      .bind(userId)
      .first<{ n: number }>(),
  ]);
  const rows = list.rows.flatMap((row) => {
    const parsed = RowSchema.safeParse(pick(row));
    return parsed.success ? [parsed.data] : [];
  });
  if (rows.length === 0) {
    return plain(EMPTY_SENT_TEXT);
  }
  return plain(
    listSentText({
      total: Math.max(counted?.n ?? 0, rows.length),
      rows,
      more: list.more,
      base: deps.base,
    }),
  );
}

// The whole call, from the context of the connected Claude: the account check, then the list.
export async function listSentCall(ctx: RelayToolContext): Promise<ToolStep> {
  const account = await resolveAccount(ctx.env.DB, ctx.props.userId);
  if (!account) {
    return failure(UNKNOWN_ACCOUNT_TEXT, "refused");
  }
  return listSentStep({
    db: ctx.env.DB,
    userId: account.userId,
    now: Date.now(),
    base: ctx.env.PUBLIC_BASE_URL.replace(/\/+$/, ""),
  });
}

// Read-only: it records nothing and returns no third-party text beyond the filtered name.
export function registerListSentTool(
  server: McpServer,
  ctx: RelayToolContext,
): void {
  registerRelayTool(server, ctx, {
    name: "list_sent",
    title: "Lister les messages envoyés",
    description:
      "Liste les messages envoyés par l'utilisateur : identifiant, destinataire vérifié, date, taille et état (livré, accepté, transmis, refusé, rappelé, expiré). Ne renvoie ni titre ni texte de message.",
    annotations: {
      title: "Lister les messages envoyés",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    effect: "none",
    // Never the error: it can carry request data.
    failureText: LIST_SENT_FAILED_TEXT,
    handler: async (_args, handlerCtx) => listSentCall(handlerCtx),
  });
}
