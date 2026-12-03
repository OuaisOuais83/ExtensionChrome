// send_to_list (plan 10-09, BRIEF-02, decisions F5, F6, F11, G15): the sender's Claude asks for a brief
// to go to every member of one of the user's send lists. Write tool, effect egress, a thin adapter
// over prepareListSend. The list is named by the user's own label and resolved among their own lists
// by the service; no tool ever lists the lists or their members (F5).
//
// This tool is declared holdPolicy "always": a model call never sends to a list, only the web
// confirmation does, where the human sees the verified address of every member who would receive it
// (a fan-out multiplies any exfiltration, F6, T-10-39). The commit step fails closed: it is never
// reached, and if the wrapper ever called it nothing would be written. Every answer is server-authored
// facts only: the count of members, the web link and the time; never a member's address or name, never
// the name of the list, never a word of the brief.
import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { BRIEF_LIMITS, TEMPLATE_IDS } from "@relay/shared";
import { z } from "zod";
import { resolveAccount } from "../../auth/account.ts";
import { prepareListSend } from "../../core/list-send.ts";
import { fmtDuration, TAINT_TTL_MS } from "../../core/policy/egress.ts";
import { logEvent } from "../../log.ts";
import {
  clockUtc,
  listHeldLines,
  listUnusableText,
  optionRefusalText,
  SEND_TO_LIST_FAILED_TEXT,
  unknownAccountText,
} from "../../read/model-text.ts";
import { keyringFromEnv } from "../../vault/vault.ts";
import {
  type RelayToolContext,
  registerRelayTool,
  type ToolStep,
} from "../register.ts";
import {
  ACTIONS_INPUT_DESCRIPTION,
  briefRefusalText,
  refusal,
  TEMPLATE_INPUT_DESCRIPTION,
} from "./send-message.ts";

// The same coarse guards as send_message: twice the code-point bound in UTF-16 units, so that a
// valid emoji-heavy brief is never cut here and every finer refusal is a readable French sentence.
// The list name is 2 to 60 characters (the rule of a list name is 1 to 60; a one-character name is
// refused before the lookup, with the same sentence as an unknown list).
const SendToListInputSchema = z.object({
  list: z
    .string()
    .min(2)
    .max(60)
    .describe("Nom de la liste d'envoi de l'utilisateur, tel qu'il l'a écrit."),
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
  read_once: z
    .boolean()
    .describe(
      "Brief à lecture unique : son texte est effacé après la première lecture par le destinataire, sur le site ou par son Claude. L'expéditeur ne peut pas le relire.",
    )
    .optional(),
  actions: z
    .array(z.string().max(600))
    .min(1)
    .max(10)
    .describe(ACTIONS_INPUT_DESCRIPTION)
    .optional(),
});

// Every list send is held: the output is the held request, and nothing else exists. No recipient, no
// address, no list name.
const SendToListOutputSchema = z.object({
  status: z.literal("pending"),
  memberCount: z.number(),
  sizeChars: z.number(),
  sizeBytes: z.number(),
  sha256: z.string(),
  confirmationUrl: z.string(),
  expiresAt: z.string(),
});

const TITLE = "Envoyer un brief à une liste";

const DESCRIPTION =
  "Envoie un brief à chacun des membres d'une liste d'envoi de l'utilisateur, désignée par son nom : un message séparé par membre. Chaque envoi à une liste attend la confirmation de l'utilisateur sur une page web, qui montre les destinataires.";

// Every log line of the tool is either a message_send event (a brief refused by its rules) or a
// list_send event: a closed outcome and, for a held send, the integer count of members. Never a name,
// an address, an id or a text (F12).
function logSend(
  sendOutcome: NonNullable<Parameters<typeof logEvent>[0]["sendOutcome"]>,
): void {
  logEvent({ event: "message_send", sendKind: "brief", sendOutcome });
}

export function registerSendToListTool(
  server: McpServer,
  ctx: RelayToolContext,
): void {
  registerRelayTool(server, ctx, {
    name: "send_to_list",
    title: TITLE,
    description: DESCRIPTION,
    inputSchema: SendToListInputSchema,
    outputSchema: SendToListOutputSchema,
    annotations: {
      title: TITLE,
      readOnlyHint: false,
      destructiveHint: true,
      // A repeat lands on the same open request: the effect is the same.
      idempotentHint: true,
      openWorldHint: true,
    },
    effect: "egress",
    // Every list send is held for the web (F6, F11): no default, no taint exception.
    holdPolicy: "always",
    // Never echoed: an internal error can carry request data.
    failureText: SEND_TO_LIST_FAILED_TEXT,
    onFailure: () => {
      logSend("failed");
    },

    prepare: async (args, { props, env, meta }) => {
      const account = await resolveAccount(env.DB, props.userId);
      if (!account) {
        logSend("refused_account");
        return { refusal: refusal(unknownAccountText(meta.assistant)) };
      }
      let ring: Awaited<ReturnType<typeof keyringFromEnv>>;
      try {
        ring = await keyringFromEnv(env);
      } catch {
        logSend("failed");
        return { refusal: refusal(SEND_TO_LIST_FAILED_TEXT, "failed") };
      }
      let prepared: Awaited<ReturnType<typeof prepareListSend>>;
      try {
        prepared = await prepareListSend(
          { db: env.DB, ring, senderId: account.userId },
          {
            listName: args.list,
            brief: {
              title: args.title,
              objective: args.objective,
              context: args.context,
              decisions: args.decisions,
              constraints: args.constraints,
              openQuestions: args.open_questions,
            },
            ...(args.actions === undefined ? {} : { actions: args.actions }),
            options: {
              readOnce: args.read_once === true,
              template: args.template ?? null,
            },
          },
        );
      } catch {
        // Never echoed: an internal error can carry request data.
        logSend("failed");
        return { refusal: refusal(SEND_TO_LIST_FAILED_TEXT, "failed") };
      }
      if (prepared.ok) {
        return {
          list: {
            list: prepared.list,
            ring,
            memberCount: prepared.memberCount,
          },
        };
      }
      switch (prepared.reason) {
        case "invalid":
          logSend("refused_invalid");
          return { refusal: refusal(briefRefusalText(prepared.refusal)) };
        case "invalid_option":
          logSend("refused_option");
          return {
            refusal: refusal(
              optionRefusalText(
                prepared.refusal,
                args.template ?? null,
                meta.assistant,
              ),
            ),
          };
        default:
          // Unknown, another person's or without a member who could receive it: one answer.
          logEvent({ event: "list_send", listSendOutcome: "refused_unknown" });
          return {
            refusal: refusal(
              listUnusableText(env.PUBLIC_BASE_URL.replace(/\/+$/, "")),
            ),
          };
      }
    },

    // A list send has no receipt to replay: the wrapper never calls this.
    replay: async (): Promise<CallToolResult> => ({
      isError: true,
      content: [{ type: "text" as const, text: SEND_TO_LIST_FAILED_TEXT }],
    }),

    // Never reached for a list (the wrapper holds it through heldList).
    held: async (): Promise<CallToolResult> => ({
      isError: true,
      content: [{ type: "text" as const, text: SEND_TO_LIST_FAILED_TEXT }],
    }),

    // The held request: the count of members, the web link and the time (F5, T-10-40). The member
    // count is a number, never a name or an address.
    heldList: async (ready, hold, { env }): Promise<CallToolResult> => {
      const base = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
      logEvent({
        event: "list_send",
        listSendOutcome: "held",
        memberCount: ready.memberCount,
      });
      return {
        content: [
          {
            type: "text" as const,
            text: listHeldLines({
              memberCount: ready.memberCount,
              base,
              pendingId: hold.pendingId,
              expiresAtHHMM: clockUtc(hold.expiresAt),
              taintWindow: fmtDuration(TAINT_TTL_MS),
              existing: hold.existing,
              ...(hold.cause === undefined ? {} : { cause: hold.cause }),
            }).join("\n"),
          },
        ],
        structuredContent: {
          status: "pending" as const,
          memberCount: ready.memberCount,
          sizeChars: ready.list.digest.sizeChars,
          sizeBytes: ready.list.digest.sizeBytes,
          sha256: ready.list.digest.sha256,
          confirmationUrl: `${base}/confirmer/${hold.pendingId}`,
          expiresAt: new Date(hold.expiresAt).toISOString(),
        },
      };
    },

    // Never reached: holdPolicy "always" holds every list send, and only the web confirmation
    // (/confirmer/:id, which goes through the caps) can make it leave. Fails closed if the wrapper
    // ever called it: nothing is written.
    commit: async (): Promise<ToolStep> => {
      logSend("failed");
      return refusal(SEND_TO_LIST_FAILED_TEXT, "failed");
    },
  });
}
