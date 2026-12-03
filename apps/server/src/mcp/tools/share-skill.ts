// share_skill (plan 09-04, SKILL-01, decisions E1, E9, E12 and S1 of phase 9): the sender's Claude
// proposes a skill of one file (the full text of SKILL.md) to a contact confirmed on both sides.
// Write tool, effect egress, the tenth tool of the connector. A thin adapter over prepareSkill: the
// wrapper (register.ts) alone decides what happens next, and this tool is declared holdPolicy
// "always": a model call never sends a skill, only the web confirmation does (the person sees the
// exact text, the flags and the SHA-256 on /confirmer/:id first). Every answer is server-authored
// facts only: no skill name, description or line of the text, no name outside the labelled phrase.
// Nothing here installs, activates or applies a skill: the recipient decides on the web (E9).
import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { resolveAccount } from "../../auth/account.ts";
import {
  fmtDuration,
  PENDING_TTL_MS,
  TAINT_TTL_MS,
} from "../../core/policy/egress.ts";
import { MAX_CANDIDATES } from "../../core/resolve-contact.ts";
import { prepareSkill } from "../../core/skill.ts";
import { logEvent } from "../../log.ts";
import {
  clockUtc,
  contactCandidateLine,
  REPLY_CONFLICT_TEXT,
  SKILL_FAILED_TEXT,
  SKILL_NOT_CONTACT_TEXT,
  skillDuplicateText,
  skillHeldLines,
  skillInvalidText,
  unknownAccountText,
} from "../../read/model-text.ts";
import { keyringFromEnv } from "../../vault/vault.ts";
import {
  type RelayToolContext,
  registerRelayTool,
  type ToolStep,
} from "../register.ts";
import { nameField, refusal, SendMessageOutputSchema } from "./send-message.ts";

// The text bound is the 100 000 UTF-16 units of the UI-SPEC: the exact rule is validateSkill (100 000
// UTF-8 bytes, which a text of that many units can only exceed), so every finer refusal is a
// readable French sentence naming its rule. There is no minimum here: an empty text reaches the
// validator and is refused as « le fichier est vide ».
const ShareSkillInputSchema = z.object({
  to: z.string().min(2).max(80),
  skill_md: z
    .string()
    .max(100_000)
    .describe("Texte complet du fichier SKILL.md, en-tête compris."),
  idempotency_key: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/)
    .optional(),
});

const TITLE = "Partager une skill avec un contact";

const DESCRIPTION =
  "Envoie une skill d'un seul fichier (le texte complet de SKILL.md, au format Agent Skills) à un contact confirmé des deux côtés, jamais par invitation. Le service refuse un fichier hors format, de plus de 100 Ko, au nom réservé ou dont l'en-tête donne des pouvoirs (allowed-tools, hooks, shell) et nomme la règle appliquée. Chaque partage est mis en attente jusqu'à confirmation de l'utilisateur sur une page web qui montre le texte exact et son empreinte. Le destinataire examine la skill sur une page web et décide seul de l'installer.";

// Every log line of the tool is a skill_share event on the tool surface: a closed outcome, and for
// a refusal by rule the closed rule code. Never a name, a size, a hash or an address.
function logShare(
  skillShareOutcome: NonNullable<
    Parameters<typeof logEvent>[0]["skillShareOutcome"]
  >,
  skillRule?: NonNullable<Parameters<typeof logEvent>[0]["skillRule"]>,
): void {
  logEvent({
    event: "skill_share",
    skillShareOutcome,
    ...(skillRule === undefined ? {} : { skillRule }),
    surface: "tool",
  });
}

export function registerShareSkillTool(
  server: McpServer,
  ctx: RelayToolContext,
): void {
  registerRelayTool(server, ctx, {
    name: "share_skill",
    title: TITLE,
    description: DESCRIPTION,
    inputSchema: ShareSkillInputSchema,
    // The send output, closed: no new field.
    outputSchema: SendMessageOutputSchema,
    annotations: {
      title: TITLE,
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: true,
    },
    effect: "egress",
    // Every skill is held for the web (E12): a skill is followed by the recipient's Claude in all
    // their conversations, and a Claude that copies a text can change it or add an instruction.
    holdPolicy: "always",
    // Never echoed: an internal error can carry request data.
    failureText: SKILL_FAILED_TEXT,
    onFailure: () => {
      logShare("failed");
    },

    prepare: async (args, { props, env, meta }) => {
      const account = await resolveAccount(env.DB, props.userId);
      if (!account) {
        logShare("refused_contact");
        return { refusal: refusal(unknownAccountText(meta.assistant)) };
      }
      let ring: Awaited<ReturnType<typeof keyringFromEnv>>;
      try {
        ring = await keyringFromEnv(env);
      } catch {
        logShare("failed");
        return {
          refusal: refusal(
            "Le partage est indisponible pour le moment : rien n'a été envoyé.",
            "failed",
          ),
        };
      }
      let prepared: Awaited<ReturnType<typeof prepareSkill>>;
      try {
        prepared = await prepareSkill(
          { db: env.DB, ring, senderId: account.userId },
          {
            to: args.to,
            text: args.skill_md,
            idempotencyKey: args.idempotency_key,
          },
        );
      } catch {
        // Never echoed: an internal error can carry request data.
        logShare("failed");
        return { refusal: refusal(SKILL_FAILED_TEXT, "failed") };
      }
      if (prepared.ok) {
        return { ready: { prepared: prepared.prepared, ring } };
      }
      switch (prepared.reason) {
        case "invalid":
          logShare("refused_rule", prepared.refusal.rule);
          return {
            refusal: refusal(
              skillInvalidText(prepared.refusal, env.PRODUCT_NAME),
            ),
          };
        case "ambiguous":
          logShare("refused_contact");
          // Names go through safeDisplayName inside the labelled phrase; at most MAX_CANDIDATES lines.
          return {
            refusal: refusal(
              [
                "Plusieurs contacts correspondent à ce destinataire : rien n'a été envoyé. Candidats :",
                ...prepared.candidates
                  .slice(0, MAX_CANDIDATES)
                  .map(contactCandidateLine),
              ].join("\n"),
            ),
          };
        case "too_many":
          logShare("refused_contact");
          return {
            refusal: refusal(
              `Plus de ${MAX_CANDIDATES} contacts correspondent à ce destinataire : rien n'a été envoyé. Précisez le nom ou l'adresse e-mail.`,
            ),
          };
        case "conflict":
          logShare("failed");
          return { refusal: refusal(REPLY_CONFLICT_TEXT) };
        default:
          logShare("refused_contact");
          return { refusal: refusal(SKILL_NOT_CONTACT_TEXT) };
      }
    },

    // A repeat is no new egress: it consumes nothing and answers from the receipt.
    replay: async (ready) => {
      const existing = ready.prepared.existing;
      if (!existing) {
        throw new Error("replay_without_receipt");
      }
      logShare("duplicate");
      return {
        content: [
          {
            type: "text" as const,
            text: skillDuplicateText({
              email: existing.recipient.email,
              messageId: existing.messageId,
              sizeBytes: existing.sizeBytes,
              sha256: existing.sha256,
            }),
          },
        ],
        structuredContent: {
          status: "duplicate" as const,
          ...existing,
          recipient: {
            contactId: existing.recipient.contactId,
            email: existing.recipient.email,
            ...nameField(existing.recipient.name),
          },
        },
      };
    },

    // Every skill is held for the human, never committed on a model call (E12, T-09-16).
    held: async (ready, hold, { env }): Promise<CallToolResult> => {
      const { prepared } = ready;
      const base = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
      logShare("held");
      return {
        content: [
          {
            type: "text" as const,
            text: skillHeldLines({
              taintWindow: fmtDuration(TAINT_TTL_MS),
              pendingTtl: fmtDuration(PENDING_TTL_MS),
              recipientEmail: prepared.recipient.email,
              recipientName: prepared.recipient.name,
              existing: hold.existing,
              sizeChars: prepared.digest.sizeChars,
              sizeBytes: prepared.digest.sizeBytes,
              sha256: prepared.digest.sha256,
              base,
              pendingId: hold.pendingId,
              expiresAtHHMM: clockUtc(hold.expiresAt),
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
        },
      };
    },

    // Never reached: holdPolicy "always" holds every new skill, and only the web confirmation
    // (/confirmer/:id, which goes through the caps) can make it leave. Fails closed if the wrapper
    // ever called it: nothing is written.
    commit: async (): Promise<ToolStep> => {
      logShare("failed");
      return refusal(SKILL_FAILED_TEXT, "failed");
    },
  });
}
