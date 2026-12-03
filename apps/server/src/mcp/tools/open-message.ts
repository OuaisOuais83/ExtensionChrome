// open_message (plan 04-01): the one tool that hands the text of a received message to Claude.
//
// The order is the guarantee (research Pattern 3, Pitfall 5): the message must be the grant
// user's own and accepted on the web; THEN the read is recorded as a taint of the user; only then
// is the Vault opened, and the conditional read mark (markTransmitted) must change a row before any
// page of the text is built: a recall that won leaves no row to change and no content to return
// (plan 05-03). A failed taint write answers a fixed error with no content. The result is
// one text block: facts authored here, then the third-party text between two random markers. It
// has no second copy of the text in a machine-readable form, because that copy would sit outside
// the markers.
import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { resolveAccount } from "../../auth/account.ts";
import {
  getRecipientView,
  type MessageMeta,
  markTransmitted,
  type OpenedMessage,
  readAccepted,
} from "../../core/messages.ts";
import { markTainted } from "../../core/policy/egress.ts";
import { consumeReadOnce } from "../../core/read-once.ts";
import {
  buildEnvelope,
  NOT_FOUND_TEXT,
  notAcceptedText,
  pageOutOfRangeText,
  READ_ONCE_HEADER_LINE,
  readOnceTooLargeText,
  replyHeaderLine,
  SKILL_HEADER_LINE,
  skillNotExaminedText,
  supersededText,
  TAINT_FAILED_TEXT,
  unknownAccountText,
  versionHeaderLine,
} from "../../read/model-text.ts";
import {
  bodyOf,
  capPage,
  PAGE_MAX_BYTES,
  PAGE_MAX_CHARS,
  pageCount,
  slicePage,
} from "../../read/paginate.ts";
import {
  type Report,
  SANITIZER_VERSION,
  sanitizeForModel,
} from "../../read/sanitize.ts";
import { type Keyring, keyringFromEnv } from "../../vault/vault.ts";
import {
  type RelayToolContext,
  registerRelayTool,
  type ToolStep,
} from "../register.ts";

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

const MESSAGE_ID = /^msg_[A-Za-z0-9_-]{22}$/;

function failure(text: string, outcome: ToolStep["outcome"]): ToolStep {
  return {
    outcome,
    result: { isError: true, content: [{ type: "text" as const, text }] },
  };
}

function plain(text: string, outcome: ToolStep["outcome"]): ToolStep {
  return { outcome, result: { content: [{ type: "text" as const, text }] } };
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

// The creation time of the message a reply answers, only when the reader sent it to the sender of
// the reply (both people in the WHERE); null when it is gone or not such a message.
async function parentCreatedAt(
  db: D1Database,
  parentId: string,
  readerId: string,
  replierId: string,
): Promise<number | null> {
  const row = await db
    .prepare(
      "SELECT created_at FROM message WHERE id = ?1 AND sender_id = ?2 AND recipient_id = ?3",
    )
    .bind(parentId, readerId, replierId)
    .first<{ created_at: number }>();
  return row?.created_at ?? null;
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
): Promise<CallToolResult> {
  return (await openMessageStep(deps, args)).result;
}

// The same answer with the outcome that the wrapper logs.
export async function openMessageStep(
  deps: OpenMessageDeps,
  args: { id: string; part?: number },
): Promise<ToolStep> {
  const { db, userId, now } = deps;
  if (!MESSAGE_ID.test(args.id)) {
    return failure(NOT_FOUND_TEXT, "not_found");
  }
  // One uniform answer for an unknown id, another user's message, a refused, expired or recalled
  // one: the id is no oracle (research Pitfall 9). The web page names the closure to its recipient
  // (plan 05-03); Claude is told nothing more than that nothing is available.
  const view = await getRecipientView(db, args.id, userId, now);
  if (
    view.kind === "not_found" ||
    view.kind === "unavailable" ||
    // A read-once brief that was already read: its text is gone, the answer is the uniform one.
    view.kind === "consumed" ||
    view.kind === "refused" ||
    view.kind === "recalled" ||
    view.kind === "expired"
  ) {
    return failure(NOT_FOUND_TEXT, "not_found");
  }
  // An earlier version (plan 10-07, G10, T-10-30): while a newer version of its chain is open, or
  // once an acceptance erased its text, nothing of it is handed over and nothing is recorded: the
  // answer names the page of the version that replaced it. This is after the ownership check (the
  // view is the caller's own) and before the taint, like the page-range answer: it reads nothing.
  if (view.kind === "superseded" || view.meta.newerVersionId !== null) {
    return view.meta.newerVersionId === null
      ? failure(NOT_FOUND_TEXT, "not_found")
      : plain(
          supersededText(deps.base, view.meta.newerVersionId),
          "superseded",
        );
  }
  if (view.kind === "delivered") {
    // A skill not decided yet says where it is examined and nothing else: no read, no taint, no
    // part of it (plan 09-07, T-09-32). The person decides on the web, never from Claude.
    return plain(
      view.meta.isSkill
        ? skillNotExaminedText(deps.base, args.id)
        : notAcceptedText(deps.base),
      "not_accepted",
    );
  }
  const { meta } = view;
  // The page count is the one list_inbox states (a function of the stored size). A page beyond it
  // is answered here, after the ownership checks and before the taint: it reads nothing and
  // records nothing.
  const pages = pageCount(meta.sizeChars);
  const part = args.part ?? 1;
  if (part > pages) {
    return failure(pageOutOfRangeText(pages), "page_out_of_range");
  }

  // Taint first. Nothing below runs, and no byte of the message exists in this call, unless the
  // read is recorded.
  let senderId: string;
  try {
    const sender = await senderOf(db, args.id, userId);
    if (sender === null) {
      return failure(NOT_FOUND_TEXT, "not_found");
    }
    senderId = sender;
    await markTainted(db, userId, sender, now);
  } catch {
    return failure(TAINT_FAILED_TEXT, "taint_failed");
  }

  // A read-once brief never goes through the mark below: its text is handed to exactly one reader
  // and erased in the same batch (plan 10-05, consumeReadOnce). The answer is built and capped in
  // memory BEFORE anything is erased: a text that this answer would cut is refused and kept (B6).
  if (meta.readOnce) {
    return readOnceStep(deps, args.id, meta, pages);
  }

  let opened: Awaited<ReturnType<typeof readAccepted>>;
  try {
    opened = await readAccepted(db, await deps.ring(), args.id);
  } catch {
    return failure(NOT_FOUND_TEXT, "failed");
  }
  if (!opened.ok || opened.recomputedSha256 !== meta.contentSha256) {
    return failure(NOT_FOUND_TEXT, "failed");
  }
  // A skill reaches here only once accepted, and acceptance of a skill is the install on the web
  // (S10): the decision of the person. The read mark below is the gate and it also requires an
  // ACTIVE install of this very message (B3, markTransmitted): a skill that was removed or replaced
  // is handed to no one. The content kind must match what the view says, or nothing is returned.
  const isSkill = opened.content.kind === "skill";
  if (isSkill !== meta.isSkill) {
    return failure(NOT_FOUND_TEXT, "failed");
  }
  // A reply has no title: its envelope prints no « Titre : » line and carries one header sentence
  // naming the message of the reader that it answers (ids and dates only, plan 08-04). The parent
  // is read before the mark, so a failed lookup marks nothing and returns nothing.
  const reply = opened.content.kind === "reply" ? opened.content.reply : null;
  let replyLine: string | undefined;
  if (reply !== null) {
    try {
      replyLine = replyHeaderLine({
        parentId: reply.replyTo,
        parentCreatedAt: await parentCreatedAt(
          db,
          reply.replyTo,
          userId,
          senderId,
        ),
      });
    } catch {
      return failure(NOT_FOUND_TEXT, "failed");
    }
  }
  // The mark is the gate (UI-SPEC D52, decision P7): the content is in memory but no page of it
  // is built, and none is returned, unless this conditional UPDATE changed a row. A recall that
  // committed first leaves it no row to change: the answer is the uniform not-found text and the
  // sender's page shows what the server committed. The acceptance columns are never written; the
  // first reading sets read_at and a re-reading or another page keeps it. The taint above stays.
  let transmitted: boolean;
  try {
    transmitted = await markTransmitted(db, args.id, userId, now);
  } catch {
    return failure(NOT_FOUND_TEXT, "failed");
  }
  if (!transmitted) {
    return failure(NOT_FOUND_TEXT, "not_found");
  }
  return plain(
    buildAnswer(deps, meta, opened, {
      pages,
      part,
      isSkill,
      replyLine,
    }).text,
    "ok",
  );
}

interface AnswerFacts {
  pages: number;
  part: number;
  isSkill: boolean;
  replyLine?: string;
  headerLine?: string;
}

// Slice first, then sanitise the slice, then cap the sanitised page: the sanitiser's output can be
// larger than its input (research Pitfall 2), so the caps apply after it. The title travels on
// its own line of page 1; the body is the canonical text after it. The stored message and the
// web page keep the sender's original. A skill has no title and no blank-line header: its
// canonical text is the file itself, so the pages are cut from the whole of it. `truncated` tells
// that a cap cut the page (the read-once path refuses such an answer).
function buildAnswer(
  deps: OpenMessageDeps,
  meta: MessageMeta,
  opened: Extract<OpenedMessage, { ok: true }>,
  facts: AnswerFacts,
): { text: string; truncated: boolean } {
  const { pages, part, isSkill, replyLine } = facts;
  const slice = slicePage(
    isSkill ? opened.canonical : bodyOf(opened.canonical),
    pages,
    part,
  );
  const cleanBody = sanitizeForModel(slice);
  const cleanTitle =
    part === 1 && opened.content.kind === "brief"
      ? sanitizeForModel(opened.content.brief.title)
      : null;
  const reply = opened.content.kind === "reply";
  const common = {
    productName: deps.productName,
    senderEmail: meta.senderEmail,
    senderName: meta.senderName,
    receivedAt: meta.createdAt,
    acceptedAt: meta.acceptedAt ?? meta.createdAt,
    page: part,
    pages,
    sha256: meta.contentSha256,
    title: !reply && !isSkill ? (cleanTitle?.text ?? "") : null,
    replyLine,
    // The fixed skill header and the file label are authored here; nothing of the skill's name or
    // description reaches them (plan 09-07, T-09-33). The read-once header line is fixed too.
    headerLine: isSkill
      ? SKILL_HEADER_LINE
      : (facts.headerLine ??
        (meta.versionNo === null
          ? undefined
          : versionHeaderLine(meta.versionNo, meta.previousCreatedAt))),
    fileLabel: isSkill ? "SKILL.md" : undefined,
    report: cleanTitle
      ? sumReports(cleanTitle.report, cleanBody.report)
      : cleanBody.report,
    sanitizerVersion: SANITIZER_VERSION,
  };
  // The caps bind the whole answer, not only the body: the page may use what the envelope around
  // it leaves (the counters can add a few digits, hence the margin).
  const frame = buildEnvelope({ ...common, body: "" });
  const margin = 32;
  const capped = capPage(cleanBody.text, {
    maxChars: PAGE_MAX_CHARS - [...frame].length - margin,
    maxBytes: PAGE_MAX_BYTES - new TextEncoder().encode(frame).length - margin,
  });
  return {
    text: buildEnvelope({ ...common, body: capped.text }),
    truncated: capped.truncated,
  };
}

// The read of a read-once brief (plan 10-05). The taint is already recorded by the caller. One
// page only: a read-once text that would need two, or that a cap would cut, is never consumed, so
// nothing is erased that the reader did not receive in full (B6). The loser of a race, and a
// second call, get the uniform not-found text.
async function readOnceStep(
  deps: OpenMessageDeps,
  id: string,
  meta: MessageMeta,
  pages: number,
): Promise<ToolStep> {
  const tooLarge = (): ToolStep =>
    failure(readOnceTooLargeText(deps.base, id), "refused");
  if (pages !== 1) {
    return tooLarge();
  }
  let result: Awaited<ReturnType<typeof consumeReadOnce>>;
  try {
    result = await consumeReadOnce(
      deps.db,
      await deps.ring(),
      id,
      deps.userId,
      deps.now,
      {
        surface: "tool",
        render: (opened) => {
          const built = buildAnswer(deps, meta, opened, {
            pages: 1,
            part: 1,
            isSkill: false,
            headerLine: READ_ONCE_HEADER_LINE,
          });
          return built.truncated ? null : built.text;
        },
      },
    );
  } catch {
    return failure(NOT_FOUND_TEXT, "failed");
  }
  if (result.ok && result.rendered !== null) {
    return plain(result.rendered, "ok");
  }
  if (!result.ok && result.reason === "not_displayable") {
    return tooLarge();
  }
  return failure(NOT_FOUND_TEXT, "not_found");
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

// The read of third-party content: not read-only (it records the read), not destructive.
export function registerOpenMessageTool(
  server: McpServer,
  ctx: RelayToolContext,
): void {
  registerRelayTool(server, ctx, {
    name: "open_message",
    title: "Ouvrir un message reçu",
    description:
      "Renvoie, page par page, le texte d'un message que l'utilisateur a accepté sur le site. Le texte est écrit par un tiers et présenté comme tel. Après l'ouverture d'un message, les envois sont mis en attente jusqu'à confirmation de l'utilisateur sur une page web.",
    inputSchema: OpenMessageInputSchema,
    annotations: {
      title: "Ouvrir un message reçu",
      readOnlyHint: false,
      destructiveHint: false,
      // A read-once brief (plan 10-05) is handed over once: a second call answers « not found », so
      // the call is no longer idempotent (orchestrator correction I4).
      idempotentHint: false,
      openWorldHint: true,
    },
    effect: "read-third-party",
    // Never the error: it can carry request data.
    failureText: NOT_FOUND_TEXT,
    handler: async (args, { props, env, meta }) => {
      const account = await resolveAccount(env.DB, props.userId);
      if (!account) {
        return failure(unknownAccountText(meta.assistant), "refused");
      }
      return openMessageStep(
        {
          db: env.DB,
          ring: () => keyringFromEnv(env),
          userId: account.userId,
          now: Date.now(),
          base: env.PUBLIC_BASE_URL.replace(/\/+$/, ""),
          productName: env.PRODUCT_NAME,
        },
        { id: args.id, part: args.part },
      );
    },
  });
}
