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
import { progressForSender } from "../../core/action-progress.ts";
import { MESSAGE_ID_PATTERN } from "../../core/message-state.ts";
import { listSent, type SentEntry, type SentRow } from "../../core/sent.ts";
import {
  EMPTY_SENT_TEXT,
  type InvitationListed,
  LIST_SENT_FAILED_TEXT,
  listSentText,
  type SentLine,
  unknownAccountText,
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
    // The message answered: only its id reaches the sentence (plan 08-04).
    replyToId: z.string().regex(MESSAGE_ID_PATTERN).nullable(),
    replyParentCreatedAt: Timestamp.nullable(),
    // A skill (plan 09-07): the row says « Skill partagée. » and an accepted one is « installée ».
    isSkill: z.boolean(),
    // A brief read once (plan 10-05): the row says so, and whether the read happened.
    readOnce: z.boolean(),
    // A version of a brief (plan 10-07): its number, and whether an accepted newer version erased
    // this earlier one's text. Only these two reach the text, as fixed sentences.
    versionNo: z.number().int().positive().nullable(),
    replaced: z.boolean(),
    // Sent through a send list (plan 10-09): only the fixed sentence reaches the text.
    viaList: z.boolean(),
    // The progress on the actions, present only while the recipient shares it (plan 10-10): two
    // integers, never an action text.
    progress: z
      .strictObject({
        done: z.number().int().nonnegative(),
        total: z.number().int().positive().max(10),
      })
      .refine((value) => value.done <= value.total)
      .optional(),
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

// The masked hint exactly as the server writes it (first character, three stars, the domain): a
// hint that does not look like that is left out rather than shown.
const HINT_PATTERN = /^[A-Za-z0-9_'+.-]\*\*\*@[A-Za-z0-9.-]{1,253}$/;

const InvitationRowSchema = z.strictObject({
  kind: z.literal("invitation"),
  id: z.string().regex(MESSAGE_ID_PATTERN),
  hint: z.string().regex(HINT_PATTERN),
  state: z.enum([
    "pending",
    "claimed",
    "confirmed",
    "declined",
    "reported",
    "sender_declined",
    "revoked",
    "expired",
  ]),
  createdAt: Timestamp,
  sizeChars: z.number().int().positive(),
  expiresAt: Timestamp,
  claimedAt: Timestamp.nullable(),
  resolvedAt: Timestamp.nullable(),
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

function pick(
  row: SentRow,
  progress: { done: number; total: number } | undefined,
): unknown {
  // The receipt digest and the web-only facts about a skill (its text was erased, an install still holds
  // it, the sender may withdraw it) are not part of the answer. The number of actions is not either:
  // only the progress that the recipient shares is (plan 10-10).
  const {
    contentSha256: _digest,
    textErased: _erased,
    installActive: _installActive,
    withdrawable: _withdrawable,
    versionPreviousId: _previous,
    supersededAt,
    supersededByNo: _supersededBy,
    actionCount: _actionCount,
    ...shown
  } = row;
  return {
    ...shown,
    replaced: supersededAt !== null,
    ...(progress === undefined ? {} : { progress }),
  };
}

// One entry of the list as the line the model reads, or nothing when it does not look like what
// the server wrote. An invitation carries no link, no code and no invitation id: its message id and
// its masked hint are all that names it.
function lineOf(
  entry: SentEntry,
  progress: ReadonlyMap<string, { done: number; total: number }>,
): SentLine[] {
  if (entry.kind === "message") {
    const parsed = RowSchema.safeParse(
      pick(entry.row, progress.get(entry.row.id)),
    );
    return parsed.success ? [parsed.data] : [];
  }
  const { invitationId: _invitation, ...shown } = entry.row;
  const parsed = InvitationRowSchema.safeParse({
    kind: "invitation",
    ...shown,
  });
  return parsed.success ? [parsed.data satisfies InvitationListed] : [];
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
  // Every message of the user and every invitation whose brief is not released yet (a confirmed one
  // is a message already).
  const [list, counted, held] = await Promise.all([
    listSent(db, userId, now),
    db
      .prepare("SELECT COUNT(*) AS n FROM message WHERE sender_id = ?1")
      .bind(userId)
      .first<{ n: number }>(),
    db
      .prepare(
        "SELECT COUNT(*) AS n FROM brief_invitation WHERE sender_id = ?1 AND state <> 'confirmed'",
      )
      .bind(userId)
      .first<{ n: number }>(),
  ]);
  // The progress on the actions, read only through progressForSender: the recipient's consent is in
  // its WHERE, so a row without consent has no entry here and says nothing (plan 10-10, T-10-46).
  const progress = new Map<string, { done: number; total: number }>();
  await Promise.all(
    list.rows
      .filter((row) => row.actionCount > 0 && row.acceptedAt !== null)
      .map(async (row) => {
        const shared = await progressForSender(db, row.id, userId, now);
        if (shared !== null) {
          progress.set(row.id, {
            done: shared.done.length,
            total: shared.total,
          });
        }
      }),
  );
  const rows = list.entries.flatMap((entry) => lineOf(entry, progress));
  if (rows.length === 0) {
    return plain(EMPTY_SENT_TEXT);
  }
  return plain(
    listSentText({
      total: Math.max((counted?.n ?? 0) + (held?.n ?? 0), rows.length),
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
    return failure(unknownAccountText(ctx.meta.assistant), "refused");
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
