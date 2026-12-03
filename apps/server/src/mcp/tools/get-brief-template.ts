import type { McpServer } from "@modelcontextprotocol/server";
import { TEMPLATE_IDS } from "@relay/shared";
import { z } from "zod";
import { templateAnswerText } from "../../read/model-text.ts";
import { type RelayToolContext, registerRelayTool } from "../register.ts";

const GetBriefTemplateInputSchema = z.object({
  template: z
    .enum(TEMPLATE_IDS)
    .describe("Identifiant du modèle : passation, freelance ou integration."),
});

// Read-only (plan 10-04, decision G5). The answer is static server text taken from the three
// templates of the shared package: no D1 read, no account read, nothing recorded, so it works while
// the user is tainted and never carries anything a person wrote (threat T-10-15).
export function registerGetBriefTemplateTool(
  server: McpServer,
  ctx: RelayToolContext,
): void {
  registerRelayTool(server, ctx, {
    name: "get_brief_template",
    title: "Lire la structure d'un modèle de brief",
    description:
      "Renvoie la structure d'un modèle de brief proposé par le service (passation de dossier, brief freelance, intégration) : pour chaque champ, les rubriques attendues. Un brief envoyé avec ce modèle doit commencer une ligne de chaque champ par ses rubriques.",
    inputSchema: GetBriefTemplateInputSchema,
    annotations: {
      title: "Lire la structure d'un modèle de brief",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    effect: "none",
    failureText: "L'appel a échoué de notre côté.",
    handler: async (args) => ({
      outcome: "ok",
      result: {
        content: [
          { type: "text" as const, text: templateAnswerText(args.template) },
        ],
      },
    }),
  });
}
