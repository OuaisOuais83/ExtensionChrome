import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { resolveAccount } from "../../auth/account.ts";
import { MAX_CANDIDATES, resolveContacts } from "../../core/resolve-contact.ts";
import { safeDisplayName } from "../../read/display-name.ts";
import {
  contactCandidateLine,
  unknownAccountText,
} from "../../read/model-text.ts";
import { type RelayToolContext, registerRelayTool } from "../register.ts";

const FindContactsInputSchema = z.object({
  query: z.string().trim().min(2).max(80),
});

const FindContactsOutputSchema = z.object({
  candidates: z.array(
    z.object({
      contactId: z.string(),
      email: z.string(),
      name: z.string().optional(),
    }),
  ),
  moreMatches: z.boolean(),
});

// A display name is third-party text: a structured field only when it passes safeDisplayName.
function nameField(name: string | undefined): { name?: string } {
  const safe = safeDisplayName(name);
  return safe === null ? {} : { name: safe };
}

// Read-only and bounded: the caller's confirmed contacts that match a name or an e-mail, five at
// most, never the whole book. Names are third-party text: they appear only in data fields and in
// candidate lines labelled as chosen by the contact, and only when they pass safeDisplayName.
export function registerFindContactsTool(
  server: McpServer,
  ctx: RelayToolContext,
): void {
  registerRelayTool(server, ctx, {
    name: "find_contacts",
    title: "Chercher un contact",
    description: `Cherche parmi les contacts confirmés de l'utilisateur ceux qui correspondent à un nom ou à une adresse e-mail. Renvoie au plus ${MAX_CANDIDATES} contacts, jamais la liste complète.`,
    inputSchema: FindContactsInputSchema,
    outputSchema: FindContactsOutputSchema,
    annotations: {
      title: "Chercher un contact",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    effect: "none",
    failureText: "L'appel a échoué de notre côté.",
    handler: async (args, { props, env, meta }) => {
      const account = await resolveAccount(env.DB, props.userId);
      if (!account) {
        return {
          outcome: "refused",
          result: {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: unknownAccountText(meta.assistant),
              },
            ],
          },
        };
      }
      const { candidates, moreMatches } = await resolveContacts(
        env.DB,
        account.userId,
        args.query,
      );
      const text = moreMatches
        ? `Plus de ${MAX_CANDIDATES} contacts correspondent : précisez le nom ou l'adresse e-mail.`
        : candidates.length === 0
          ? "Aucun contact confirmé ne correspond."
          : candidates.map(contactCandidateLine).join("\n");
      return {
        outcome: "ok",
        result: {
          content: [{ type: "text" as const, text }],
          structuredContent: {
            // The internal user id stays on the server.
            candidates: candidates.map((candidate) => ({
              contactId: candidate.contactId,
              email: candidate.email,
              ...nameField(candidate.name),
            })),
            moreMatches,
          },
        },
      };
    },
  });
}
