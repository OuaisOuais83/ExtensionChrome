import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { resolveAccount } from "../../auth/account.ts";
import { type RelayToolContext, registerRelayTool } from "../register.ts";

const WhoamiOutputSchema = z.object({
  name: z.string(),
  email: z.string(),
});

// Read-only. The identity comes from D1 at call time and never from the grant props, so a
// renamed account shows its new name and a deleted account is reported as unknown.
export function registerWhoamiTool(
  server: McpServer,
  ctx: RelayToolContext,
): void {
  registerRelayTool(server, ctx, {
    name: "whoami",
    title: "Compte relié",
    description: `Indique à quel compte ${ctx.env.PRODUCT_NAME} ce Claude est relié.`,
    outputSchema: WhoamiOutputSchema,
    annotations: {
      title: "Compte relié",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    effect: "none",
    failureText: "L'appel a échoué de notre côté.",
    handler: async (_args, { props, env }) => {
      const account = await resolveAccount(env.DB, props.userId);
      if (!account) {
        return {
          outcome: "refused",
          result: {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: "Compte inconnu : reconnectez ce Claude.",
              },
            ],
          },
        };
      }
      const product = env.PRODUCT_NAME;
      const text =
        account.name.trim() === ""
          ? `Ce Claude est relié au compte ${account.email} sur ${product}.`
          : `Ce Claude est relié au compte de ${account.name} (${account.email}) sur ${product}.`;
      return {
        outcome: "ok",
        result: {
          content: [{ type: "text" as const, text }],
          structuredContent: { name: account.name, email: account.email },
        },
      };
    },
  });
}
