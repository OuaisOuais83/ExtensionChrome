// open_message (plan 04-01): the one tool that hands the text of a received message to Claude.
//
// The order is the guarantee (research Pattern 3, Pitfall 5): the message must be the grant
// user's own and accepted on the web; THEN the read is recorded as a taint of the user; only then
// is the Vault opened. A failed taint write answers a fixed error with no content. The result is
// one text block: facts authored here, then the third-party text between two random markers. It
// has no second copy of the text in a machine-readable form, because that copy would sit outside
// the markers.
import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { type AccountProps, resolveAccount } from "../../auth/account.ts";
import { getRecipientView, readAccepted } from "../../core/messages.ts";
import { markTainted } from "../../core/policy/egress.ts";
import {
  buildEnvelope,
  NOT_FOUND_TEXT,
  notAcceptedText,
  pageOutOfRangeText,
  TAINT_FAILED_TEXT,
  UNKNOWN_ACCOUNT_TEXT,
} from "../../read/model-text.ts";
import {
  type Report,
  SANITIZER_VERSION,
  sanitizeForModel,
} from "../../read/sanitize.ts";
import { type Keyring, keyringFromEnv } from "../../vault/vault.ts";

export interface OpenMessageDeps {
  db: D1Database;
  ring: () => Promise<Keyring>;
  // The user of the grant: the only recipient this call may read for.
  userId: string;
  now: number;
  // PUBLIC_BASE_URL without a trailing slash.
  base: string;
  productName: string;
}

type TextResult = CallToolResult;

const MESSAGE_ID = /^msg_[A-Za-z0-9_-]{22}$/;

function failure(text: string): TextResult {
  return { isError: true, content: [{ type: "text" as const, text }] };
}

function plain(text: string): TextResult {
  return { content: [{ type: "text" as const, text }] };
}

// The sender's id, for the taint's source. The recipient is in the WHERE, like everywhere else.
async function senderOf(
  db: D1Database,
  id: string,
  userId: string,
): Promise<string | null> {
  const row = await db
    .prepare(
      "SELECT sender_id FROM message WHERE id = ?1 AND recipient_id = ?2",
    )
    .bind(id, userId)
    .first<{ sender_id: string }>();
  return row?.sender_id ?? null;
}

function sumReports(a: Report, b: Report): Report {
  return {
    invisibleRemoved: a.invisibleRemoved + b.invisibleRemoved,
    hiddenTagText: a.hiddenTagText || b.hiddenTagText,
    images: a.images + b.images,
    links: a.links + b.links,
    html: a.html + b.html,
  };
}

export async function openMessageForModel(
  deps: OpenMessageDeps,
  args: { id: string; part?: number },
): Promise<TextResult> {
  const { db, userId, now } = deps;
  if (!MESSAGE_ID.test(args.id)) {
    return failure(NOT_FOUND_TEXT);
  }
  // One uniform answer for an unknown id, another user's message, a refused, expired or recalled
  // one: the id is no oracle (research Pitfall 9).
  const view = await getRecipientView(db, args.id, userId, now);
  if (
    view.kind === "not_found" ||
    view.kind === "unavailable" ||
    view.kind === "refused"
  ) {
    return failure(NOT_FOUND_TEXT);
  }
  if (view.kind === "delivered") {
    return plain(notAcceptedText(deps.base));
  }
  const { meta } = view;
  // The tracer reads a single page; paging arrives with plan 04-03.
  if ((args.part ?? 1) > 1) {
    return failure(pageOutOfRangeText(1));
  }

  // Taint first. Nothing below runs, and no byte of the message exists in this call, unless the
  // read is recorded.
  try {
    const sender = await senderOf(db, args.id, userId);
    if (sender === null) {
      return failure(NOT_FOUND_TEXT);
    }
    await markTainted(db, userId, sender, now);
  } catch {
    return failure(TAINT_FAILED_TEXT);
  }

  let opened: Awaited<ReturnType<typeof readAccepted>>;
  try {
    opened = await readAccepted(db, await deps.ring(), args.id);
  } catch {
    return failure(NOT_FOUND_TEXT);
  }
  if (!opened.ok || opened.recomputedSha256 !== meta.contentSha256) {
    return failure(NOT_FOUND_TEXT);
  }
  // The title travels on its own line of the envelope: the body is the canonical text after its
  // first line and the blank line that follows.
  const firstBreak = opened.canonical.indexOf("\n\n");
  const body = firstBreak === -1 ? "" : opened.canonical.slice(firstBreak + 2);
  // Sanitised after the slice (a single page here; 04-03 slices first, research Pitfall 2). The
  // title and the body are separate texts, so each is sanitised alone and the counts are summed.
  // The stored message and the web page keep the sender's original.
  const cleanTitle = sanitizeForModel(opened.brief.title);
  const cleanBody = sanitizeForModel(body);
  const text = buildEnvelope({
    productName: deps.productName,
    senderEmail: meta.senderEmail,
    receivedAt: meta.createdAt,
    acceptedAt: meta.acceptedAt ?? meta.createdAt,
    page: 1,
    pages: 1,
    sha256: meta.contentSha256,
    title: cleanTitle.text,
    body: cleanBody.text,
    report: sumReports(cleanTitle.report, cleanBody.report),
    sanitizerVersion: SANITIZER_VERSION,
  });

  // Marked read on the first reading only; the acceptance columns are never written here.
  await db
    .prepare(
      `UPDATE message SET state = 'read', read_at = ?1
        WHERE id = ?2 AND recipient_id = ?3 AND state = 'accepted'`,
    )
    .bind(now, args.id, userId)
    .run();
  return plain(text);
}

const OpenMessageInputSchema = z.object({
  id: z.string().min(1).max(64),
  part: z
    .number()
    .int()
    .min(1)
    .max(1000)
    .optional()
    .describe("Numéro de page, à partir de 1."),
});

export interface RegisterOpenMessageDeps {
  props: AccountProps;
  env: Env;
}

// The read of third-party content: not read-only (it records the read), not destructive.
export function registerOpenMessageTool(
  server: McpServer,
  deps: RegisterOpenMessageDeps,
): void {
  server.registerTool(
    "open_message",
    {
      title: "Ouvrir un message reçu",
      description:
        "Renvoie, page par page, le texte d'un message que l'utilisateur a accepté sur le site. Le texte est écrit par un tiers et présenté comme tel. Après l'ouverture d'un message, les envois sont mis en attente jusqu'à confirmation de l'utilisateur sur une page web.",
      inputSchema: OpenMessageInputSchema,
      annotations: {
        title: "Ouvrir un message reçu",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (args) => {
      try {
        const account = await resolveAccount(deps.env.DB, deps.props.userId);
        if (!account) {
          return failure(UNKNOWN_ACCOUNT_TEXT);
        }
        return await openMessageForModel(
          {
            db: deps.env.DB,
            ring: () => keyringFromEnv(deps.env),
            userId: account.userId,
            now: Date.now(),
            base: deps.env.PUBLIC_BASE_URL.replace(/\/+$/, ""),
            productName: deps.env.PRODUCT_NAME,
          },
          { id: args.id, part: args.part },
        );
      } catch {
        // Never the error: it can carry request data.
        return failure(NOT_FOUND_TEXT);
      }
    },
  );
}
