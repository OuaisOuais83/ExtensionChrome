// send_brief_version (plan 10-06, BRIEF-01, decisions F1, G7, F11): a new version of a brief the
// user already sent. Write tool, effect egress, a thin adapter over prepareVersion and
// admitAndCommit. The recipient is never an argument: the service takes it from the version it
// replaces, read with the caller as sender (T-10-25); no `to`, no `read_once` (a read-once brief has
// no version). The wrapper (register.ts) alone decides whether the version is replayed, held for the
// web (holdPolicy « after-read », like send_message: a version can carry whatever a read taught the
// model) or committed; every answer is server-authored facts only (no brief text, no title).
import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { BRIEF_LIMITS, TEMPLATE_IDS } from "@relay/shared";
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
import type { PreparedSend, SendResult } from "../../core/send-message.ts";
import { prepareVersion } from "../../core/version.ts";
import { logEvent } from "../../log.ts";
import {
  capText,
  clockUtc,
  optionRefusalText,
  unknownAccountText,
  VERSION_CONFLICT_TEXT,
  VERSION_FAILED_TEXT,
  VERSION_IDENTICAL_TEXT,
  VERSION_TOO_MANY_TEXT,
  VERSION_UNAVAILABLE_TEXT,
  versionDuplicateText,
  versionHeldLines,
  versionSentText,
} from "../../read/model-text.ts";
import { keyringFromEnv } from "../../vault/vault.ts";
import {
  type EgressReady,
  type RelayToolContext,
  registerRelayTool,
  type ToolStep,
} from "../register.ts";
import {
  ACTIONS_INPUT_DESCRIPTION,
  briefRefusalText,
  nameField,
  optionLines,
  refusal,
  SendMessageOutputSchema,
  shownOptions,
  TEMPLATE_INPUT_DESCRIPTION,
} from "./send-message.ts";

// The same coarse guards as send_message: twice the code-point bound in UTF-16 units, so that a
// valid emoji-heavy brief is never cut here and every finer refusal is a readable French sentence.
const SendBriefVersionInputSchema = z.object({
  message_id: z
    .string()
    .min(1)
    .max(64)
    .describe(
      "Identifiant d'un brief que l'utilisateur a envoyé : le brief dont ceci est une nouvelle version.",
    ),
  title: z.string().max(BRIEF_LIMITS.title.max * 2),
  objective: z.string().max(BRIEF_LIMITS.objective.max * 2),
  context: z.string().max(BRIEF_LIMITS.context.max * 2),
  decisions: z.string().max(BRIEF_LIMITS.decisions.max * 2),
  constraints: z.string().max(BRIEF_LIMITS.constraints.max * 2),
  open_questions: z.string().max(BRIEF_LIMITS.openQuestions.max * 2),
  template: z
    .enum(TEMPLATE_IDS)
    .describe(TEMPLATE_INPUT_DESCRIPTION)
    .optional(),
  actions: z
    .array(z.string().max(600))
    .min(1)
    .max(10)
    .describe(ACTIONS_INPUT_DESCRIPTION)
    .optional(),
  idempotency_key: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/)
    .optional(),
});

// The send output (closed), the number of the version and the id of the version it replaces.
const SendBriefVersionOutputSchema = SendMessageOutputSchema.extend({
  versionNo: z.number().optional(),
  replaces: z.string().optional(),
});

const TITLE = "Envoyer une nouvelle version d'un brief";

const DESCRIPTION =
  "Envoie une nouvelle version d'un brief que l'utilisateur a déjà envoyé, au même destinataire et dans le même fil. Le destinataire voit ce qui change avant de l'accepter ; ensuite son Claude ne lit plus que la dernière version. Après la lecture d'un message reçu, l'envoi est mis en attente jusqu'à confirmation de l'utilisateur sur une page web.";

// Every log line of the tool is a send event of the kind « version ».
function logVersion(
  sendOutcome: NonNullable<Parameters<typeof logEvent>[0]["sendOutcome"]>,
): void {
  logEvent({ event: "message_send", sendKind: "version", sendOutcome });
}

function linkOf(prepared: PreparedSend) {
  const link = prepared.version;
  if (!link) {
    throw new Error("version_without_link");
  }
  return link;
}

// The answer to a send use case result of a version, with its log lines. A refusal is an isError
// result with one text item and no structuredContent.
function renderVersionResult(
  result: SendResult,
  ctx: RelayToolContext,
  prepared: PreparedSend,
): ToolStep {
  if (!result.ok) {
    if (
      result.reason === "version_unavailable" ||
      result.reason === "unknown_recipient"
    ) {
      // A contact that ended before the commit is answered like any other unavailable previous
      // version: the refusal reveals nothing about the relation.
      logVersion("refused_version_unavailable");
      return refusal(VERSION_UNAVAILABLE_TEXT);
    }
    if (result.reason === "waiting_cap") {
      logEvent({
        event: "rate_limit",
        limitCode: "limite_en_attente_destinataire",
      });
      return refusal(capText("limite_en_attente_destinataire"), "limited");
    }
    if (result.reason === "conflict") {
      logVersion("refused_conflict");
      return refusal(VERSION_CONFLICT_TEXT);
    }
    logVersion("failed");
    return refusal(VERSION_FAILED_TEXT, "failed");
  }
  logVersion(result.status);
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
  // The browser notice is independent of the e-mail row: one best-effort attempt, only for a
  // version this call created (never a repeat).
  if (result.status === "sent") {
    ctx.waitUntil(dispatchArrivalPush(ctx.env, result.receipt.messageId));
  }
  const { receipt } = result;
  const link = linkOf(prepared);
  const line = {
    email: receipt.recipient.email,
    messageId: receipt.messageId,
    versionNo: link.versionNo,
    previousCreatedAt: link.previousCreatedAt,
    sizeChars: receipt.sizeChars,
    sha256: receipt.sha256,
    sendsTotal: receipt.sendsTotal,
  };
  const sentence =
    result.status === "duplicate"
      ? versionDuplicateText(line)
      : versionSentText(line);
  return {
    outcome: result.status === "duplicate" ? "replayed" : "ok",
    result: {
      content: [
        {
          type: "text" as const,
          text: `${sentence}${optionLines(shownOptions(prepared))}`,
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
        versionNo: link.versionNo,
        replaces: link.previousId,
      },
    },
  };
}

export function registerSendBriefVersionTool(
  server: McpServer,
  ctx: RelayToolContext,
): void {
  registerRelayTool(server, ctx, {
    name: "send_brief_version",
    title: TITLE,
    description: DESCRIPTION,
    inputSchema: SendBriefVersionInputSchema,
    outputSchema: SendBriefVersionOutputSchema,
    annotations: {
      title: TITLE,
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: true,
    },
    effect: "egress",
    // Held only after a read or while a received skill is installed, like send_message (F11): the
    // recipient is the one of a brief the user wrote, never a text the model was handed.
    holdPolicy: "after-read",
    // Never echoed: an internal error can carry request data.
    failureText: VERSION_FAILED_TEXT,
    onFailure: () => {
      logVersion("failed");
    },

    prepare: async (args, { props, env, meta }) => {
      const account = await resolveAccount(env.DB, props.userId);
      if (!account) {
        logVersion("refused_account");
        return { refusal: refusal(unknownAccountText(meta.assistant)) };
      }
      let ring: Awaited<ReturnType<typeof keyringFromEnv>>;
      try {
        ring = await keyringFromEnv(env);
      } catch {
        logVersion("failed");
        return { refusal: refusal(VERSION_FAILED_TEXT, "failed") };
      }
      let prepared: Awaited<ReturnType<typeof prepareVersion>>;
      try {
        prepared = await prepareVersion(
          { db: env.DB, ring, senderId: account.userId },
          {
            previousId: args.message_id,
            brief: {
              title: args.title,
              objective: args.objective,
              context: args.context,
              decisions: args.decisions,
              constraints: args.constraints,
              openQuestions: args.open_questions,
            },
            ...(args.actions === undefined ? {} : { actions: args.actions }),
            template: args.template ?? null,
            idempotencyKey: args.idempotency_key,
          },
        );
      } catch {
        // Never echoed: an internal error can carry request data.
        logVersion("failed");
        return { refusal: refusal(VERSION_FAILED_TEXT, "failed") };
      }
      if (prepared.ok) {
        return { ready: { prepared: prepared.prepared, ring } };
      }
      switch (prepared.reason) {
        case "invalid":
          logVersion("refused_invalid");
          return { refusal: refusal(briefRefusalText(prepared.refusal)) };
        case "invalid_option":
          logVersion("refused_option");
          return {
            refusal: refusal(
              optionRefusalText(
                prepared.refusal,
                args.template ?? null,
                meta.assistant,
              ),
            ),
          };
        case "version_identical":
          logVersion("refused_version_identical");
          return { refusal: refusal(VERSION_IDENTICAL_TEXT) };
        case "too_many_versions":
          logVersion("refused_version_unavailable");
          return { refusal: refusal(VERSION_TOO_MANY_TEXT) };
        case "conflict":
          logVersion("refused_conflict");
          return { refusal: refusal(VERSION_CONFLICT_TEXT) };
        default:
          logVersion("refused_version_unavailable");
          return { refusal: refusal(VERSION_UNAVAILABLE_TEXT) };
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
      return renderVersionResult(
        { ok: true, status: "duplicate", receipt: existing, notification },
        ctx,
        ready.prepared,
      ).result;
    },

    // After a read, the version is held for the human, never committed (T-10-28).
    held: async (ready, hold, { env }): Promise<CallToolResult> => {
      const { prepared } = ready;
      const link = linkOf(prepared);
      const base = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
      return {
        content: [
          {
            type: "text" as const,
            text: versionHeldLines({
              taintWindow: fmtDuration(TAINT_TTL_MS),
              pendingTtl: fmtDuration(PENDING_TTL_MS),
              recipientEmail: prepared.recipient.email,
              recipientName: prepared.recipient.name,
              existing: hold.existing,
              ...(hold.cause === undefined ? {} : { cause: hold.cause }),
              sizeChars: prepared.digest.sizeChars,
              base,
              pendingId: hold.pendingId,
              expiresAtHHMM: clockUtc(hold.expiresAt),
              versionNo: link.versionNo,
              previousCreatedAt: link.previousCreatedAt,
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
          versionNo: link.versionNo,
          replaces: link.previousId,
        },
      };
    },

    // The commit goes through the caps like any send: slots taken before the write, given back when
    // nothing left, a refusal that writes nothing (G30).
    commit: async (ready: EgressReady, { env }) => {
      let outcome: Awaited<ReturnType<typeof admitAndCommit>>;
      try {
        outcome = await admitAndCommit(
          { db: env.DB, ring: ready.ring, senderId: ready.prepared.senderId },
          ready.prepared,
        );
      } catch {
        // Never echoed: an internal error can carry request data.
        logVersion("failed");
        return refusal(VERSION_FAILED_TEXT, "failed");
      }
      if (outcome.kind === "limited") {
        return refusal(
          capText(outcome.code, { retryAt: outcome.retryAt }),
          "limited",
        );
      }
      return renderVersionResult(outcome.result, ctx, ready.prepared);
    },
  });
}
