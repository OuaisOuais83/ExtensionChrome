import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { type AccountProps, resolveAccount } from "../../auth/account.ts";
import {
  candidateLine,
  MAX_CANDIDATES,
  resolveContacts,
} from "../../core/resolve-contact.ts";

export interface FindContactsDeps {
  props: AccountProps;
  env: Pick<Env, "DB">;
}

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

// Read-only and bounded: the caller's confirmed contacts that match a name or an e-mail, five at
// most, never the whole book. Names are third-party text: they appear only in data fields and
// candidate lines, and only when they pass safeLabel (the resolver already applied it).
export function registerFindContactsTool(
  server: McpServer,
  deps: FindContactsDeps,
): void {
  server.registerTool(
    "find_contacts",
    {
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
    },
    async (args) => {
      const account = await resolveAccount(deps.env.DB, deps.props.userId);
      if (!account) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: "Compte inconnu : reconnectez ce Claude.",
            },
          ],
        };
      }
      const { candidates, moreMatches } = await resolveContacts(
        deps.env.DB,
        account.userId,
        args.query,
      );
      const text = moreMatches
        ? `Plus de ${MAX_CANDIDATES} contacts correspondent : précisez le nom ou l'adresse e-mail.`
        : candidates.length === 0
          ? "Aucun contact confirmé ne correspond."
          : candidates.map(candidateLine).join("\n");
      return {
        content: [{ type: "text" as const, text }],
        structuredContent: {
          // The internal user id stays on the server.
          candidates: candidates.map((candidate) => ({
            contactId: candidate.contactId,
            email: candidate.email,
            ...(candidate.name === undefined ? {} : { name: candidate.name }),
          })),
          moreMatches,
        },
      };
    },
  );
}
