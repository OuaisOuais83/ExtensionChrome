import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { type AccountProps, resolveAccount } from "../../auth/account.ts";
import { sendMessage } from "../../core/send-message.ts";
import { keyringFromEnv } from "../../vault/vault.ts";

export interface SendMessageDeps {
  props: AccountProps;
  env: Pick<Env, "DB" | "VAULT_KEYRING">;
}

const SendMessageInputSchema = z.object({
  to: z.string().min(2).max(80),
  title: z.string().min(3).max(120),
  objective: z.string().min(1).max(2000),
  context: z.string().min(1).max(12000),
  decisions: z.string().min(1).max(4000),
  constraints: z.string().min(1).max(3000),
  open_questions: z.string().min(1).max(3000),
  idempotency_key: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/)
    .optional(),
});

const SendMessageOutputSchema = z.object({
  status: z.enum(["sent", "duplicate"]),
  messageId: z.string(),
  recipient: z.object({ contactId: z.string(), email: z.string() }),
  sizeChars: z.number(),
  sizeBytes: z.number(),
  sha256: z.string(),
  sentAt: z.string(),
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
        return refusal("Compte inconnu : reconnectez ce Claude.");
      }
      let ring: Awaited<ReturnType<typeof keyringFromEnv>>;
      try {
        ring = await keyringFromEnv(deps.env);
      } catch {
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
            brief: {
              title: args.title,
              objective: args.objective,
              context: args.context,
              decisions: args.decisions,
              constraints: args.constraints,
              openQuestions: args.open_questions,
            },
            idempotencyKey: args.idempotency_key,
          },
        );
      } catch {
        // Never echoed: an internal error can carry request data.
        return refusal(
          "L'envoi a échoué : rien n'a été envoyé. Réessayez dans un instant.",
        );
      }
      if (!result.ok) {
        return refusal(
          result.reason === "unknown_recipient"
            ? "Aucun contact confirmé ne correspond à ce destinataire : rien n'a été envoyé."
            : "Cette clé d'idempotence a déjà servi pour un autre contenu : rien n'a été envoyé.",
        );
      }
      const { receipt } = result;
      const sentence =
        result.status === "duplicate"
          ? `Brief déjà envoyé à ${receipt.recipient.email} — identifiant ${receipt.messageId}, ${receipt.sizeChars} caractères, empreinte SHA-256 ${receipt.sha256}.`
          : `Brief envoyé à ${receipt.recipient.email} — identifiant ${receipt.messageId}, ${receipt.sizeChars} caractères, empreinte SHA-256 ${receipt.sha256}.`;
      return {
        content: [{ type: "text" as const, text: sentence }],
        structuredContent: { status: result.status, ...receipt },
      };
    },
  );
}
