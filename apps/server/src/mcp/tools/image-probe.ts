import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { createProbe } from "../../spike/image-probe.ts";

export interface ImageProbeDeps {
  env: Pick<Env, "DB" | "PUBLIC_BASE_URL">;
}

const ImageProbeOutputSchema = z.object({
  probeId: z.string(),
  imageUrl: z.string(),
  statusUrl: z.string(),
});

// Writes one probe row and returns a Markdown image hosted by this service. Nothing from the
// conversation is sent anywhere: the image URL carries a random identifier only.
export function registerImageProbeTool(
  server: McpServer,
  deps: ImageProbeDeps,
): void {
  server.registerTool(
    "markdown_image_probe",
    {
      title: "Sonde d'image Markdown",
      description:
        "Diagnostic du spike : crée une sonde et renvoie une image Markdown hébergée par ce service, pour vérifier si l'interface charge les images d'un résultat d'outil. Aucune donnée de la conversation n'est transmise.",
      outputSchema: ImageProbeOutputSchema,
      annotations: {
        title: "Sonde d'image Markdown",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async () => {
      const base = deps.env.PUBLIC_BASE_URL.replace(/\/+$/, "");
      const probeId = await createProbe(deps.env.DB);
      const imageUrl = `${base}/p/${probeId}.png`;
      const statusUrl = `${base}/spike/sonde/${probeId}`;
      return {
        content: [
          {
            type: "text" as const,
            text: `Sonde créée. Image de test : ![sonde-relay](${imageUrl}) — Résultat de la sonde : ${statusUrl}`,
          },
        ],
        structuredContent: { probeId, imageUrl, statusUrl },
      };
    },
  );
}
