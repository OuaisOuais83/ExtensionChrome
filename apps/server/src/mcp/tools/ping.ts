import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { resolveSpikeAccount, type SpikeProps } from "../../spike/identity.ts";
import type { RequestMeta } from "../server.ts";

export interface PingDeps {
  props: SpikeProps;
  env: Pick<Env, "SPIKE_ACCOUNT_EMAIL">;
  meta: RequestMeta;
}

const PingOutputSchema = z.object({
  pong: z.literal(true),
  account: z.string(),
  serverTime: z.string(),
  era: z.string(),
  clientCaps: z.string(),
});

// Read-only: reports that the connector answers and which account this Claude is linked to.
export function registerPingTool(server: McpServer, deps: PingDeps): void {
  server.registerTool(
    "ping",
    {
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
    },
    async () => {
      // Resolved at request time: the grant only stores an opaque identifier.
      const account = await resolveSpikeAccount(deps.env, deps.props.userId);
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
      const serverTime = new Date().toISOString();
      const era = deps.meta.era ?? "inconnu";
      const clientCaps = deps.meta.clientCaps ?? "";
      return {
        content: [
          {
            type: "text" as const,
            text: `pong — compte relié : ${account.label} — heure du serveur : ${serverTime} — protocole : ${era} — capacités déclarées : ${clientCaps || "inconnues"}`,
          },
        ],
        structuredContent: {
          pong: true as const,
          account: account.label,
          serverTime,
          era,
          clientCaps,
        },
      };
    },
  );
}
