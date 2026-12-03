import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { resolveAccount } from "../../auth/account.ts";
import { unknownAccountText } from "../../read/model-text.ts";
import { type RelayToolContext, registerRelayTool } from "../register.ts";

const PingOutputSchema = z.object({
  pong: z.literal(true),
  account: z.string(),
  serverTime: z.string(),
  era: z.string(),
  clientCaps: z.string(),
});

// Read-only: reports that the connector answers and which account this Claude is linked to.
export function registerPingTool(
  server: McpServer,
  ctx: RelayToolContext,
): void {
  registerRelayTool(server, ctx, {
    name: "ping",
    title: "Ping",
    description:
      "Vérifie que le connecteur répond et indique le compte auquel ce Claude est relié.",
    outputSchema: PingOutputSchema,
    annotations: {
      title: "Ping",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    effect: "none",
    failureText: "L'appel a échoué de notre côté.",
    handler: async (_args, { props, env, meta }) => {
      // Resolved at request time: the grant only stores an opaque identifier.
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
      const serverTime = new Date().toISOString();
      const era = meta.era ?? "inconnu";
      const clientCaps = meta.clientCaps ?? "";
      return {
        outcome: "ok",
        result: {
          content: [
            {
              type: "text" as const,
              text: `pong — compte relié : ${account.email} — heure du serveur : ${serverTime} — protocole : ${era} — capacités déclarées : ${clientCaps || "inconnues"}`,
            },
          ],
          structuredContent: {
            pong: true as const,
            account: account.email,
            serverTime,
            era,
            clientCaps,
          },
        },
      };
    },
  });
}
