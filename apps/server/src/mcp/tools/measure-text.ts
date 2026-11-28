import type { McpServer } from "@modelcontextprotocol/server";
import {
  findLastMarker,
  generateSpikeCorpus,
  measureText,
  SPIKE_CORPUS_SIZES,
  type TextMeasurement,
} from "@relay/shared";
import { z } from "zod";

const MeasureTextInputSchema = z.object({ text: z.string().max(400000) });

const MeasureTextOutputSchema = z.object({
  codePoints: z.number(),
  utf16Length: z.number(),
  utf8Bytes: z.number(),
  lines: z.number(),
  sha256: z.string(),
  lastMarker: z.string().nullable(),
  matchedSize: z.number().nullable(),
});

type Reference = { size: number; measurement: TextMeasurement };

// Computed once per isolate: the corpora are deterministic.
let references: Promise<Reference[]> | undefined;

function getReferences(): Promise<Reference[]> {
  references ??= Promise.all(
    SPIKE_CORPUS_SIZES.map(async (size) => ({
      size,
      measurement: await measureText(generateSpikeCorpus(size)),
    })),
  );
  return references;
}

// Plain ASCII space as thousands separator, stable across runtimes (no locale data needed).
function formatSize(size: number): string {
  return String(size).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

// Diagnostic only: reports measurements of the received text, never a slice of it. The text
// never reaches the logs either: the handler records the argument size only.
export function registerMeasureTextTool(server: McpServer): void {
  server.registerTool(
    "measure_text",
    {
      title: "Mesurer un texte",
      description:
        "Diagnostic du spike : compte les caractères et les octets UTF-8 du texte reçu, calcule son empreinte SHA-256 et la compare aux corpus de référence de 5 000, 20 000 et 50 000 caractères.",
      inputSchema: MeasureTextInputSchema,
      outputSchema: MeasureTextOutputSchema,
      annotations: {
        title: "Mesurer un texte",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ text }) => {
      const measurement = await measureText(text);
      const match = (await getReferences()).find(
        (reference) => reference.measurement.sha256 === measurement.sha256,
      );
      const matchedSize = match?.size ?? null;
      const lastMarker = findLastMarker(text);
      const verdict =
        matchedSize === null
          ? "DIFFÉRENT de tous les corpus de référence"
          : `IDENTIQUE au corpus de référence ${formatSize(matchedSize)}`;
      return {
        content: [
          {
            type: "text" as const,
            text: `${verdict}. caractères (points de code) : ${measurement.codePoints} — UTF-16 : ${measurement.utf16Length} — octets UTF-8 : ${measurement.utf8Bytes} — lignes : ${measurement.lines} — SHA-256 : ${measurement.sha256} — dernier jalon reçu : ${lastMarker ?? "aucun"}`,
          },
        ],
        structuredContent: { ...measurement, lastMarker, matchedSize },
      };
    },
  );
}
