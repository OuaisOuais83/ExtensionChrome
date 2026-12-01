// list_inbox (plan 04-03, RECV-04 and RECV-03): « lis mes messages ». The list is server metadata
// only: the opaque identifier, the verified e-mail of the sender, the reception date, the size and
// the state. No title, no preview, no text for any state, and no query below selects the payload
// column or the Vault. A sender-chosen name appears only through safeDisplayName, in its labelled
// sentence. The tool writes nothing (decision R8).
import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { type AccountProps, resolveAccount } from "../../auth/account.ts";
import { markTainted } from "../../core/policy/egress.ts";
import {
  EMPTY_INBOX_TEXT,
  LIST_FAILED_TEXT,
  LIST_MAX_MESSAGES,
  type ListedMessage,
  listInboxText,
  TAINT_FAILED_TEXT,
  UNKNOWN_ACCOUNT_TEXT,
} from "../../read/model-text.ts";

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
  total: z.number().int().nonnegative(),
});

function plain(text: string): CallToolResult {
  return { content: [{ type: "text" as const, text }] };
}

function failure(text: string): CallToolResult {
  return { isError: true, content: [{ type: "text" as const, text }] };
}

export async function listInboxForModel(
  deps: ListInboxDeps,
): Promise<CallToolResult> {
  const { db, userId, now } = deps;
  if (deps.taints ?? LIST_INBOX_TAINTS) {
    try {
      await markTainted(db, userId, null, now);
    } catch {
      return failure(TAINT_FAILED_TEXT);
    }
  }
  // The recipient is in the WHERE. Only messages that can still be read or accepted are listed:
  // refused, recalled, expired, past their validity and purged ones are not. The payload column is
  // tested for presence and never selected.
  const result = await db
    .prepare(
      `SELECT m."id" AS id, u."email" AS sender_email, u."name" AS sender_name,
              m.created_at, m.size_chars, m.state, COUNT(*) OVER () AS total
         FROM message m JOIN "user" u ON u."id" = m.sender_id
        WHERE m.recipient_id = ?1
          AND m.state IN ('delivered', 'accepted', 'read')
          AND m.expires_at > ?2
          AND m.ciphertext IS NOT NULL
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
    });
  }
  if (rows.length === 0) {
    return plain(EMPTY_INBOX_TEXT);
  }
  return plain(listInboxText({ total, rows, base: deps.base }));
}

export interface RegisterListInboxDeps {
  props: AccountProps;
  env: Env;
}

// Read-only: it records nothing and returns no third-party text beyond the filtered name.
export function registerListInboxTool(
  server: McpServer,
  deps: RegisterListInboxDeps,
): void {
  server.registerTool(
    "list_inbox",
    {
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
    },
    async () => {
      try {
        const account = await resolveAccount(deps.env.DB, deps.props.userId);
        if (!account) {
          return failure(UNKNOWN_ACCOUNT_TEXT);
        }
        return await listInboxForModel({
          db: deps.env.DB,
          userId: account.userId,
          now: Date.now(),
          base: deps.env.PUBLIC_BASE_URL.replace(/\/+$/, ""),
        });
      } catch {
        // Never the error: it can carry request data.
        return failure(LIST_FAILED_TEXT);
      }
    },
  );
}
