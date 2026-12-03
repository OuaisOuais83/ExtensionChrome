// list_inbox (plan 04-03, RECV-04 and RECV-03): « lis mes messages ». The list is server metadata
// only: the opaque identifier, the verified e-mail of the sender, the reception date, the size and
// the state. No title, no preview, no text for any state, and no query below selects the payload
// column or the Vault. A reply row adds one server sentence naming the message it answers (an id and
// a date, plan 08-04); a skill row adds one fixed sentence saying it is examined and installed on a
// web page (plan 09-07). A sender-chosen name appears only through safeDisplayName, in its labelled
// sentence. The tool writes nothing (decision R8). What it showed is stamped as « signalled » by the
// wrapper in register.ts, after this handler has read (plan 04.1-02, research Pitfall 15 and A14):
// the handler only reports the ids it listed (ToolStep.signalled) and so stays read-only.

import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { isTemplateId, SKILL_CANON_VERSION } from "@relay/shared";
import { z } from "zod";
import { resolveAccount } from "../../auth/account.ts";
import { markTainted } from "../../core/policy/egress.ts";
import { getReminderPref } from "../../core/reminders.ts";
import {
  latestOpenClause,
  previousVersionSelect,
} from "../../core/version-clause.ts";
import type { AssistantWordsKind } from "../../oauth/assistant.ts";
import {
  EMPTY_INBOX_TEXT,
  LIST_FAILED_TEXT,
  LIST_MAX_MESSAGES,
  type ListedMessage,
  listInboxText,
  listInboxWithPref,
  TAINT_FAILED_TEXT,
  unknownAccountText,
} from "../../read/model-text.ts";
import {
  type RelayToolContext,
  registerRelayTool,
  type ToolStep,
} from "../register.ts";

// Decision R8 (research assumption A8): listing records no taint. A validated 40-character name is
// an accepted residual surface because the sender is already a mutual contact. One constant to
// flip if the owner wants zero tolerance.
export const LIST_INBOX_TAINTS = false;

export interface ListInboxDeps {
  db: D1Database;
  userId: string;
  now: number;
  // PUBLIC_BASE_URL without a trailing slash.
  base: string;
  // Defaults to LIST_INBOX_TAINTS; a parameter so that a test can prove the flip.
  taints?: boolean;
  // The assistant of the caller: the words of the reminders line and of the skill and signalled
  // sentences (plan 11-03). Absent: the Claude words.
  assistant?: AssistantWordsKind;
}

// Every column is parsed before it is rendered: a row that does not look like what the server
// wrote is left out rather than shown.
const RowSchema = z.strictObject({
  id: z.string().regex(/^msg_[A-Za-z0-9_-]{22}$/),
  sender_email: z.email().max(254),
  sender_name: z.string().nullable(),
  created_at: z.number().int().positive(),
  size_chars: z.number().int().positive(),
  state: z.enum(["delivered", "accepted", "read"]),
  reminded_at: z.number().int().positive().nullable(),
  // The message this one answers, and the creation time of that message when it is one the reader
  // sent to this sender (null otherwise): the thread sentence is built from these two only.
  reply_to_id: z
    .string()
    .regex(/^msg_[A-Za-z0-9_-]{22}$/)
    .nullable(),
  parent_created_at: z.number().int().positive().nullable(),
  // 3 for a skill (plan 09-07): only the kind reaches the text, as a fixed sentence.
  canon_v: z.number().int().positive(),
  // The options of a brief (plan 10-04): the template identifier (mapped to its label, a value
  // outside the three is ignored) and the number of actions; never the actions themselves.
  template: z.string().nullable(),
  read_once: z.number().int().min(0).max(1),
  action_count: z.number().int().nonnegative(),
  // A version of a brief (plan 10-07): its number and the day of the earlier version it replaces.
  version_no: z.number().int().positive().nullable(),
  prev_created_at: z.number().int().positive().nullable(),
  total: z.number().int().nonnegative(),
});

function plain(text: string, signalled: readonly string[] = []): ToolStep {
  return {
    outcome: "ok",
    result: { content: [{ type: "text" as const, text }] },
    signalled,
  };
}

function failure(text: string, outcome: ToolStep["outcome"]): ToolStep {
  return {
    outcome,
    result: { isError: true, content: [{ type: "text" as const, text }] },
  };
}

export async function listInboxForModel(
  deps: ListInboxDeps,
): Promise<CallToolResult> {
  return (await listInboxStep(deps)).result;
}

// The same answer with the outcome that the wrapper logs.
export async function listInboxStep(deps: ListInboxDeps): Promise<ToolStep> {
  const { db, userId, now } = deps;
  if (deps.taints ?? LIST_INBOX_TAINTS) {
    try {
      await markTainted(db, userId, null, now);
    } catch {
      return failure(TAINT_FAILED_TEXT, "taint_failed");
    }
  }
  // The recipient is in the WHERE. Only messages that can still be read or accepted are listed:
  // refused, recalled, expired, past their validity and purged ones are not. The payload column is
  // tested for presence and never selected.
  const result = await db
    .prepare(
      `SELECT m."id" AS id, u."email" AS sender_email, u."name" AS sender_name,
              m.created_at, m.size_chars, m.state, m.reminded_at, m.reply_to_id,
              p.created_at AS parent_created_at, m.canon_v, m.template, m.read_once, m.action_count,
              m.version_no, pv.created_at AS prev_created_at, COUNT(*) OVER () AS total
         FROM message m JOIN "user" u ON u."id" = m.sender_id
         LEFT JOIN message p ON p."id" = m.reply_to_id
                            AND p.sender_id = m.recipient_id AND p.recipient_id = m.sender_id
         LEFT JOIN message pv ON pv."id" = ${previousVersionSelect("m", true)}
        WHERE m.recipient_id = ?1
          AND m.state IN ('delivered', 'accepted', 'read')
          AND m.expires_at > ?2
          AND m.ciphertext IS NOT NULL
          AND ${latestOpenClause("m", "?2")}
        ORDER BY m.created_at DESC, m."id" DESC
        LIMIT ?3`,
    )
    .bind(userId, now, LIST_MAX_MESSAGES)
    .all();
  const rows: ListedMessage[] = [];
  let total = 0;
  for (const raw of result.results) {
    const parsed = RowSchema.safeParse(raw);
    if (!parsed.success) {
      continue;
    }
    const row = parsed.data;
    total = row.total;
    rows.push({
      id: row.id,
      senderEmail: row.sender_email,
      senderName: row.sender_name,
      createdAt: row.created_at,
      sizeChars: row.size_chars,
      state: row.state,
      remindedAt: row.reminded_at,
      replyTo:
        row.reply_to_id === null
          ? null
          : {
              parentId: row.reply_to_id,
              parentCreatedAt: row.parent_created_at,
            },
      isSkill: row.canon_v === SKILL_CANON_VERSION,
      template: isTemplateId(row.template) ? row.template : null,
      actionCount: row.action_count,
      ...(row.read_once === 1 ? { readOnce: true } : {}),
      ...(row.version_no === null
        ? {}
        : {
            version: {
              no: row.version_no,
              previousCreatedAt: row.prev_created_at,
            },
          }),
    });
  }
  // The user's own switch: the listing says so on its first line. A preference that cannot be read
  // counts as « on »: the listing is still served (it is what the user asked for).
  let remindersOn = true;
  try {
    remindersOn = (await getReminderPref(db, userId)).enabled;
  } catch {
    remindersOn = true;
  }
  if (rows.length === 0) {
    return plain(
      listInboxWithPref(EMPTY_INBOX_TEXT, remindersOn, deps.assistant),
    );
  }
  // The ids shown, in the order shown: the wrapper stamps them after this read (decision N3).
  return plain(
    listInboxWithPref(
      listInboxText({
        total,
        rows,
        base: deps.base,
        assistant: deps.assistant,
      }),
      remindersOn,
      deps.assistant,
    ),
    rows.map((row) => row.id),
  );
}

// Read-only: it records nothing and returns no third-party text beyond the filtered name.
export function registerListInboxTool(
  server: McpServer,
  ctx: RelayToolContext,
): void {
  registerRelayTool(server, ctx, {
    name: "list_inbox",
    title: "Lister les messages reçus",
    description:
      "Liste les messages reçus par l'utilisateur : identifiant, expéditeur vérifié, date, taille et état. Ne renvoie ni titre ni texte de message.",
    annotations: {
      title: "Lister les messages reçus",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    effect: "none",
    // Never the error: it can carry request data.
    failureText: LIST_FAILED_TEXT,
    handler: async (_args, { props, env, meta }) => {
      const account = await resolveAccount(env.DB, props.userId);
      if (!account) {
        return failure(unknownAccountText(meta.assistant), "refused");
      }
      return listInboxStep({
        db: env.DB,
        userId: account.userId,
        now: Date.now(),
        base: env.PUBLIC_BASE_URL.replace(/\/+$/, ""),
        assistant: meta.assistant,
      });
    },
  });
}
