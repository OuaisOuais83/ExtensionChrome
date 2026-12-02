// reply_to_message (plan 08-03, REPLY-01): an answer to a message the user received and accepted.
// Write tool, effect egress, the ninth tool of the connector. A thin adapter over prepareReply and
// admitAndCommit: the recipient is never an argument (the service derives it from the message
// answered), the wrapper (register.ts) alone decides whether the reply is replayed, held for the
// web or committed, and every answer is server-authored facts only (no reply text, no title of the
// message answered, no name outside the labelled phrase).
import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { REPLY_LIMITS } from "@relay/shared";
import { z } from "zod";
import { resolveAccount } from "../../auth/account.ts";
import { dispatchNotification, readNotification } from "../../core/notify.ts";
import {
  fmtDuration,
  PENDING_TTL_MS,
  TAINT_TTL_MS,
} from "../../core/policy/egress.ts";
import { admitAndCommit } from "../../core/policy/limits.ts";
import { dispatchArrivalPush } from "../../core/push.ts";
import { prepareReply } from "../../core/reply.ts";
import type { SendResult } from "../../core/send-message.ts";
import { logEvent } from "../../log.ts";
import {
  capText,
  clockUtc,
  REPLY_CONFLICT_TEXT,
  REPLY_FAILED_TEXT,
  REPLY_UNAVAILABLE_TEXT,
  replyDuplicateText,
  replyHeldLines,
  replyInvalidText,
  replyNotAcceptedText,
  replySentText,
} from "../../read/model-text.ts";
import { keyringFromEnv } from "../../vault/vault.ts";
import {
  type EgressReady,
  type RelayToolContext,
  registerRelayTool,
  type ToolStep,
} from "../register.ts";
import { nameField, refusal, SendMessageOutputSchema } from "./send-message.ts";

// The text bound is coarse on purpose: twice the code-point bound in UTF-16 units, so that a valid
// emoji-heavy reply is never cut here and every finer refusal is a readable French sentence.
const ReplyToMessageInputSchema = z.object({
  message_id: z
    .string()
    .min(1)
    .max(64)
    .describe("Identifiant du message reçu auquel répondre."),
  text: z
    .string()
    .max(REPLY_LIMITS.text.max * 2)
    .describe("Texte de la réponse."),
  idempotency_key: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/)
    .optional(),
});

// The send output, closed, and the id of the message answered.
const ReplyToMessageOutputSchema = SendMessageOutputSchema.extend({
  inReplyTo: z.string(),
});

const TITLE = "Répondre à un message reçu";

const DESCRIPTION =
  "Envoie une réponse en texte libre à l'expéditeur d'un message reçu que l'utilisateur a accepté sur le site. Le destinataire est toujours l'expéditeur du message d'origine, déterminé par le service ; la réponse est rattachée au même fil et le message d'origine n'est pas recopié. Le destinataire l'accepte ou la refuse sur une page web avant de pouvoir la lire. Après la lecture d'un message reçu, la réponse est mise en attente jusqu'à confirmation de l'utilisateur sur une page web.";

// Every log line of the tool is a send event of the kind « reply ».
function logReply(
  sendOutcome: NonNullable<Parameters<typeof logEvent>[0]["sendOutcome"]>,
): void {
  logEvent({ event: "message_send", sendKind: "reply", sendOutcome });
}

// The answer to a send use case result of a reply, with its log lines. A refusal is an isError
// result with one text item and no structuredContent.
function renderReplyResult(
  result: SendResult,
  ctx: RelayToolContext,
  parentId: string,
): ToolStep {
  if (!result.ok) {
    if (result.reason === "reply_unavailable") {
      logReply("refused_reply_unavailable");
      return refusal(REPLY_UNAVAILABLE_TEXT);
    }
    if (result.reason === "waiting_cap") {
      logEvent({
        event: "rate_limit",
        limitCode: "limite_en_attente_destinataire",
      });
      return refusal(capText("limite_en_attente_destinataire"), "limited");
    }
    if (result.reason === "conflict") {
      logReply("refused_conflict");
      return refusal(REPLY_CONFLICT_TEXT);
    }
    logReply("failed");
    return refusal(REPLY_FAILED_TEXT, "failed");
  }
  logReply(result.status);
  // The e-mail is a courtesy: dispatched after the answer, never awaited, never able to change it.
  const { notification } = result;
  if (notification?.state === "pending") {
    logEvent({
      event: "notification",
      notifyKind: "message_received",
      notifyOutcome: "queued",
    });
    ctx.waitUntil(dispatchNotification(ctx.env, notification.id));
  } else if (notification?.state === "suppressed" && result.status === "sent") {
    logEvent({
      event: "notification",
      notifyKind: "message_received",
      notifyOutcome: "suppressed",
    });
  }
  // The browser notice is independent of the e-mail row: one best-effort attempt, only for a reply
  // this call created (never a repeat).
  if (result.status === "sent") {
    ctx.waitUntil(dispatchArrivalPush(ctx.env, result.receipt.messageId));
  }
  const { receipt } = result;
  const line = {
    email: receipt.recipient.email,
    messageId: receipt.messageId,
    parentId,
    sizeChars: receipt.sizeChars,
    sha256: receipt.sha256,
    sendsTotal: receipt.sendsTotal,
  };
  return {
    outcome: result.status === "duplicate" ? "replayed" : "ok",
    result: {
      content: [
        {
          type: "text" as const,
          text:
            result.status === "duplicate"
              ? replyDuplicateText(line)
              : replySentText(line),
        },
      ],
      structuredContent: {
        status: result.status,
        ...receipt,
        recipient: {
          contactId: receipt.recipient.contactId,
          email: receipt.recipient.email,
          ...nameField(receipt.recipient.name),
        },
        inReplyTo: parentId,
      },
    },
  };
}

function parentOf(ready: EgressReady): string {
  const link = ready.prepared.replyTo;
  if (!link) {
    throw new Error("reply_without_parent");
  }
  return link.parentId;
}

export function registerReplyToMessageTool(
  server: McpServer,
  ctx: RelayToolContext,
): void {
  registerRelayTool(server, ctx, {
    name: "reply_to_message",
    title: TITLE,
    description: DESCRIPTION,
    inputSchema: ReplyToMessageInputSchema,
    outputSchema: ReplyToMessageOutputSchema,
    annotations: {
      title: TITLE,
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: true,
    },
    effect: "egress",
    // Never echoed: an internal error can carry request data.
    failureText: REPLY_FAILED_TEXT,
    onFailure: () => {
      logReply("failed");
    },

    prepare: async (args, { props, env }) => {
      const account = await resolveAccount(env.DB, props.userId);
      if (!account) {
        logReply("refused_account");
        return { refusal: refusal("Compte inconnu : reconnectez ce Claude.") };
      }
      let ring: Awaited<ReturnType<typeof keyringFromEnv>>;
      try {
        ring = await keyringFromEnv(env);
      } catch {
        logReply("failed");
        return {
          refusal: refusal(
            "La réponse est indisponible pour le moment : rien n'a été envoyé.",
            "failed",
          ),
        };
      }
      let prepared: Awaited<ReturnType<typeof prepareReply>>;
      try {
        prepared = await prepareReply(
          { db: env.DB, ring, senderId: account.userId },
          {
            parentId: args.message_id,
            text: args.text,
            idempotencyKey: args.idempotency_key,
          },
        );
      } catch {
        // Never echoed: an internal error can carry request data.
        logReply("failed");
        return { refusal: refusal(REPLY_FAILED_TEXT, "failed") };
      }
      if (prepared.ok) {
        return { ready: { prepared: prepared.prepared, ring } };
      }
      switch (prepared.reason) {
        case "invalid":
          logReply("refused_invalid");
          return { refusal: refusal(replyInvalidText(prepared.refusal)) };
        case "not_accepted":
          logReply("refused_reply_not_accepted");
          return {
            refusal: refusal(
              replyNotAcceptedText(
                env.PUBLIC_BASE_URL.replace(/\/+$/, ""),
                args.message_id,
              ),
            ),
          };
        case "conflict":
          logReply("refused_conflict");
          return { refusal: refusal(REPLY_CONFLICT_TEXT) };
        default:
          logReply("refused_reply_unavailable");
          return { refusal: refusal(REPLY_UNAVAILABLE_TEXT) };
      }
    },

    // A repeat is no new egress: it works while tainted and consumes nothing.
    replay: async (ready, { env }) => {
      const existing = ready.prepared.existing;
      if (!existing) {
        throw new Error("replay_without_receipt");
      }
      const notification = await readNotification(
        env.DB,
        "message_received",
        existing.messageId,
      );
      return renderReplyResult(
        { ok: true, status: "duplicate", receipt: existing, notification },
        ctx,
        parentOf(ready),
      ).result;
    },

    // After a read the reply is held for the human, never committed (T-04-03, T-08-09).
    held: async (ready, hold, { env }): Promise<CallToolResult> => {
      const { prepared } = ready;
      const parentId = parentOf(ready);
      const base = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
      return {
        content: [
          {
            type: "text" as const,
            text: replyHeldLines({
              taintWindow: fmtDuration(TAINT_TTL_MS),
              pendingTtl: fmtDuration(PENDING_TTL_MS),
              recipientEmail: prepared.recipient.email,
              recipientName: prepared.recipient.name,
              existing: hold.existing,
              sizeChars: prepared.digest.sizeChars,
              base,
              pendingId: hold.pendingId,
              expiresAtHHMM: clockUtc(hold.expiresAt),
              parentId,
            }).join("\n"),
          },
        ],
        structuredContent: {
          status: "pending" as const,
          recipient: {
            contactId: prepared.recipient.contactId,
            email: prepared.recipient.email,
            ...nameField(prepared.recipient.name),
          },
          sizeChars: prepared.digest.sizeChars,
          sizeBytes: prepared.digest.sizeBytes,
          sha256: prepared.digest.sha256,
          confirmationUrl: `${base}/confirmer/${hold.pendingId}`,
          expiresAt: new Date(hold.expiresAt).toISOString(),
          inReplyTo: parentId,
        },
      };
    },

    // The commit goes through the caps: slots taken before the write, given back when nothing
    // left, a refusal that writes nothing (SEND-05).
    commit: async (ready: EgressReady, { env }) => {
      let outcome: Awaited<ReturnType<typeof admitAndCommit>>;
      try {
        outcome = await admitAndCommit(
          { db: env.DB, ring: ready.ring, senderId: ready.prepared.senderId },
          ready.prepared,
        );
      } catch {
        // Never echoed: an internal error can carry request data.
        logReply("failed");
        return refusal(REPLY_FAILED_TEXT, "failed");
      }
      if (outcome.kind === "limited") {
        return refusal(
          capText(outcome.code, { retryAt: outcome.retryAt }),
          "limited",
        );
      }
      return renderReplyResult(outcome.result, ctx, parentOf(ready));
    },
  });
}
