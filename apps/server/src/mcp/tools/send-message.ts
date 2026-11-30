import type { McpServer } from "@modelcontextprotocol/server";
import {
  BRIEF_FIELD_LABELS,
  BRIEF_LIMITS,
  type BriefRefusal,
  validateBrief,
} from "@relay/shared";
import { z } from "zod";
import { type AccountProps, resolveAccount } from "../../auth/account.ts";
import { dispatchNotification } from "../../core/notify.ts";
import { candidateLine, MAX_CANDIDATES } from "../../core/resolve-contact.ts";
import { sendMessage } from "../../core/send-message.ts";
import { logEvent } from "../../log.ts";
import { keyringFromEnv } from "../../vault/vault.ts";

export interface SendMessageDeps {
  props: AccountProps;
  env: Env;
  // Runs the arrival e-mail after the answer has gone out.
  waitUntil: (promise: Promise<unknown>) => void;
}

// The exact rule of a brief is validateBrief (code points, control characters, single-line
// title). The bounds below are coarse guards only: twice the code-point bound in UTF-16 units,
// so that a valid emoji-heavy brief is never cut here and every finer refusal is a readable
// French sentence from the handler.
const SendMessageInputSchema = z.object({
  to: z.string().min(2).max(80),
  title: z.string().max(BRIEF_LIMITS.title.max * 2),
  objective: z.string().max(BRIEF_LIMITS.objective.max * 2),
  context: z.string().max(BRIEF_LIMITS.context.max * 2),
  decisions: z.string().max(BRIEF_LIMITS.decisions.max * 2),
  constraints: z.string().max(BRIEF_LIMITS.constraints.max * 2),
  open_questions: z.string().max(BRIEF_LIMITS.openQuestions.max * 2),
  idempotency_key: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/)
    .optional(),
});

const SendMessageOutputSchema = z.object({
  status: z.enum(["sent", "duplicate"]),
  messageId: z.string(),
  recipient: z.object({
    contactId: z.string(),
    email: z.string(),
    name: z.string().optional(),
  }),
  sizeChars: z.number(),
  sizeBytes: z.number(),
  sha256: z.string(),
  sentAt: z.string(),
  sendsTotal: z.number(),
});

// Every refusal is an isError result with one text item and no structuredContent: the SDK
// rewrites a structuredContent that fails the output schema, but lets an error pass untouched
// (research Pitfall 6). No refusal text carries a contact name or any text of the brief.
function refusal(text: string) {
  return {
    isError: true as const,
    content: [{ type: "text" as const, text }],
  };
}

// U+00A0 between thousands (French typography for new strings, like fr() in the UI).
function fmt(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
}

// One fixed sentence per refusal: it names the field and the rule, never a submitted value.
function briefRefusalText(refusal: BriefRefusal): string {
  if (refusal.field === "total") {
    return `Brief refusé : l'ensemble dépasse ${fmt(BRIEF_LIMITS.bodyTotal)} caractères. Rien n'a été envoyé.`;
  }
  const label = BRIEF_FIELD_LABELS[refusal.field];
  const limits = BRIEF_LIMITS[refusal.field];
  const reasons: Record<BriefRefusal["reason"], string> = {
    empty: "est vide",
    too_short: `est trop court (minimum ${fmt(limits.min)} caractères)`,
    too_long: `dépasse ${fmt(limits.max)} caractères`,
    multiline: "doit tenir sur une ligne",
    control_character: "contient un caractère de contrôle",
    malformed_unicode: "contient un caractère Unicode invalide",
  };
  return `Brief refusé : le champ ${label} ${reasons[refusal.reason]}. Rien n'a été envoyé.`;
}

// Write tool. A thin adapter over the sendMessage use case: it resolves the account, the
// keyring and the arguments, and words the answer.
export function registerSendMessageTool(
  server: McpServer,
  deps: SendMessageDeps,
): void {
  server.registerTool(
    "send_message",
    {
      title: "Envoyer un brief",
      description:
        "Envoie un brief structuré (objectif, contexte, décisions, contraintes, questions ouvertes) à un contact confirmé de l'utilisateur. Le destinataire l'accepte ou le refuse sur une page web avant de pouvoir le lire.",
      inputSchema: SendMessageInputSchema,
      outputSchema: SendMessageOutputSchema,
      annotations: {
        title: "Envoyer un brief",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (args) => {
      const account = await resolveAccount(deps.env.DB, deps.props.userId);
      if (!account) {
        logEvent({ event: "message_send", sendOutcome: "refused_account" });
        return refusal("Compte inconnu : reconnectez ce Claude.");
      }
      const brief = {
        title: args.title,
        objective: args.objective,
        context: args.context,
        decisions: args.decisions,
        constraints: args.constraints,
        openQuestions: args.open_questions,
      };
      const checked = validateBrief(brief);
      if (!checked.ok) {
        logEvent({ event: "message_send", sendOutcome: "refused_invalid" });
        return refusal(briefRefusalText(checked.refusal));
      }
      let ring: Awaited<ReturnType<typeof keyringFromEnv>>;
      try {
        ring = await keyringFromEnv(deps.env);
      } catch {
        logEvent({ event: "message_send", sendOutcome: "failed" });
        return refusal(
          "L'envoi est indisponible pour le moment : rien n'a été envoyé.",
        );
      }
      let result: Awaited<ReturnType<typeof sendMessage>>;
      try {
        result = await sendMessage(
          { db: deps.env.DB, ring, senderId: account.userId },
          {
            to: args.to,
            brief,
            idempotencyKey: args.idempotency_key,
          },
        );
      } catch {
        // Never echoed: an internal error can carry request data.
        logEvent({ event: "message_send", sendOutcome: "failed" });
        return refusal("L'envoi a échoué de notre côté : rien n'a été envoyé.");
      }
      if (!result.ok) {
        if (result.reason === "invalid") {
          logEvent({ event: "message_send", sendOutcome: "refused_invalid" });
          return refusal(briefRefusalText(result.refusal));
        }
        if (result.reason === "unknown_recipient") {
          logEvent({ event: "message_send", sendOutcome: "refused_unknown" });
          return refusal(
            "Aucun contact confirmé ne correspond à ce destinataire : rien n'a été envoyé.",
          );
        }
        if (result.reason === "ambiguous") {
          logEvent({ event: "message_send", sendOutcome: "refused_ambiguous" });
          // Candidate names already passed safeLabel; at most MAX_CANDIDATES lines.
          return refusal(
            [
              "Plusieurs contacts correspondent à ce destinataire : rien n'a été envoyé. Candidats :",
              ...result.candidates.map(candidateLine),
            ].join("\n"),
          );
        }
        if (result.reason === "too_many") {
          logEvent({ event: "message_send", sendOutcome: "refused_ambiguous" });
          return refusal(
            `Plus de ${MAX_CANDIDATES} contacts correspondent à ce destinataire : rien n'a été envoyé. Précisez le nom ou l'adresse e-mail.`,
          );
        }
        logEvent({ event: "message_send", sendOutcome: "refused_conflict" });
        return refusal(
          "Cette clé d'idempotence a déjà servi pour un autre brief : rien n'a été envoyé.",
        );
      }
      logEvent({ event: "message_send", sendOutcome: result.status });
      // The e-mail is a courtesy: dispatched after the answer, never awaited, never able to
      // change it. A row already sent or suppressed (a repeat) is left alone.
      const { notification } = result;
      if (notification?.state === "pending") {
        logEvent({
          event: "notification",
          notifyKind: "message_received",
          notifyOutcome: "queued",
        });
        deps.waitUntil(dispatchNotification(deps.env, notification.id));
      } else if (
        notification?.state === "suppressed" &&
        result.status === "sent"
      ) {
        logEvent({
          event: "notification",
          notifyKind: "message_received",
          notifyOutcome: "suppressed",
        });
      }
      const { receipt } = result;
      const count = `Envois effectués : ${fmt(receipt.sendsTotal)}.`;
      const sentence =
        result.status === "duplicate"
          ? `Brief déjà envoyé à ${receipt.recipient.email} — identifiant ${receipt.messageId}, ${receipt.sizeChars} caractères, empreinte SHA-256 ${receipt.sha256}. ${count}`
          : `Brief envoyé à ${receipt.recipient.email} — identifiant ${receipt.messageId}, ${receipt.sizeChars} caractères, empreinte SHA-256 ${receipt.sha256}. ${count}`;
      return {
        content: [{ type: "text" as const, text: sentence }],
        structuredContent: { status: result.status, ...receipt },
      };
    },
  );
}
