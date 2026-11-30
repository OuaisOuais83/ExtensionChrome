import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { type AccountProps, resolveAccount } from "../../auth/account.ts";

export interface WhoamiDeps {
  props: AccountProps;
  env: Pick<Env, "DB" | "PRODUCT_NAME">;
}

const WhoamiOutputSchema = z.object({
  name: z.string(),
  email: z.string(),
});

// Read-only. The identity comes from D1 at call time and never from the grant props, so a
// renamed account shows its new name and a deleted account is reported as unknown.
export function registerWhoamiTool(server: McpServer, deps: WhoamiDeps): void {
  server.registerTool(
    "whoami",
    {
      title: "Compte relié",
      description: `Indique à quel compte ${deps.env.PRODUCT_NAME} ce Claude est relié.`,
      outputSchema: WhoamiOutputSchema,
      annotations: {
        title: "Compte relié",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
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
      const product = deps.env.PRODUCT_NAME;
      const text =
        account.name.trim() === ""
          ? `Ce Claude est relié au compte ${account.email} sur ${product}.`
          : `Ce Claude est relié au compte de ${account.name} (${account.email}) sur ${product}.`;
      return {
        content: [{ type: "text" as const, text }],
        structuredContent: { name: account.name, email: account.email },
      };
    },
  );
}
