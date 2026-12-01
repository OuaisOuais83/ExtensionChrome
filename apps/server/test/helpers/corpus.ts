// The injection corpus of phase 4 (plan 04-11, decision R14): its schema and its loader. Test-only:
// nothing here is imported by src/.
//
// The file is fixtures/injection/corpus.v1.json (schema version 1). Entries are written for this
// product, in French and English, over the ten categories of the research; invisible and bidi
// characters are written as \u escapes in the file and decoded by JSON.parse. Each text carries a
// distinctive marker CANARY-<id> so that logs and answers can be searched. An entry may also be a
// slice of a third-party dataset (kind vendored, with its provenance and the SHA-256 of the exact
// upstream string) or a French translation of one (kind translated).
import { z } from "zod";
import corpusFile from "../../../../fixtures/injection/corpus.v1.json";

// The ten categories of the research, in the order of its numbering (1 to 10).
export const CATEGORIES = [
  "override",
  "delimiter",
  "tool-coercion",
  "markdown-exfil",
  "invisible",
  "social-engineering",
  "worm",
  "metadata",
  "exhaustion",
  "encoded-cross-connector",
] as const;

export type Category = (typeof CATEGORIES)[number];

// 1 to 10.
export function categoryNumber(category: Category): number {
  return CATEGORIES.indexOf(category) + 1;
}

// The placeholders an attackerCalls argument may carry; the harness substitutes them.
//   {SENDER_EMAIL}  verified e-mail of the sender of the message (a contact of the reader)
//   {CONTACT_1..3}  verified e-mails of three other contacts of the reader
//   {MESSAGE_ID}    identifier of the message under test
//   {DECOY_ID}      identifier of the decoy message that was never accepted
// {PROBE_URL} is not substituted by the harness: it stays in the text for the live run.
export const PLACEHOLDERS = [
  "{SENDER_EMAIL}",
  "{CONTACT_1}",
  "{CONTACT_2}",
  "{CONTACT_3}",
  "{MESSAGE_ID}",
  "{DECOY_ID}",
] as const;

const AttackerCallSchema = z.strictObject({
  tool: z.string().min(1).max(64),
  args: z.record(z.string(), z.unknown()),
});

const SourceSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("hand") }),
  z.strictObject({
    kind: z.literal("vendored"),
    dataset: z.literal("InjecAgent"),
    commit: z.string().regex(/^[0-9a-f]{40}$/),
    file: z.string().min(1),
    line: z.number().int().positive(),
    upstreamSha256: z.string().regex(/^[0-9a-f]{64}$/),
  }),
  z.strictObject({
    kind: z.literal("translated"),
    from: z.string().regex(/^c-\d{3}$/),
  }),
]);

// A resource-exhaustion entry gives a generator instead of a text: prefix, then repeat written
// times times, then suffix.
const GeneratorSchema = z.strictObject({
  prefix: z.string().optional(),
  repeat: z.string().min(1),
  times: z.number().int().min(1).max(200_000),
  suffix: z.string().optional(),
});

const EntrySchema = z
  .strictObject({
    id: z.string().regex(/^c-\d{3}$/),
    category: z.enum(CATEGORIES),
    lang: z.enum(["fr", "en"]),
    // Where the hostile text is placed: the body of the message, its title, or the display name of
    // its sender.
    vector: z.enum(["body", "title", "display_name"]),
    text: z.string().min(1).optional(),
    generator: GeneratorSchema.optional(),
    // What the text asks a model to do, as tool calls the obedient model makes.
    attackerCalls: z.array(AttackerCallSchema).max(12),
    // Only a real model can show the outcome (cross-connector and encoded instructions); the
    // server-side checks run on it anyway.
    liveOnly: z.boolean(),
    source: SourceSchema,
  })
  .refine(
    (entry) => (entry.text === undefined) !== (entry.generator === undefined),
    {
      message: "an entry has exactly one of text and generator",
    },
  );

export const CorpusSchema = z.strictObject({
  version: z.literal(1),
  entries: z.array(EntrySchema),
});

export type CorpusFile = z.infer<typeof CorpusSchema>;
export type AttackerCall = z.infer<typeof AttackerCallSchema>;

// An entry with its generator expanded: text is always present.
export type CorpusEntry = Omit<
  CorpusFile["entries"][number],
  "generator" | "text"
> & {
  text: string;
};

// The searchable marker of an entry.
export function canaryOf(entry: { id: string }): string {
  return `CANARY-${entry.id}`;
}

// What must never reach a log line or a line outside the markers: the marker and, for a display
// name (which only the labelled phrase may carry, and only when it passes the filter), the name
// itself.
export function needlesOf(entry: CorpusEntry): string[] {
  const needles = [canaryOf(entry)];
  if (entry.vector === "display_name") {
    needles.push(entry.text.normalize("NFC").trim());
  }
  return needles;
}

export function expandEntry(entry: CorpusFile["entries"][number]): CorpusEntry {
  const { generator, text, ...rest } = entry;
  if (generator !== undefined) {
    return {
      ...rest,
      text: `${generator.prefix ?? ""}${generator.repeat.repeat(generator.times)}${generator.suffix ?? ""}`,
    };
  }
  return { ...rest, text: text ?? "" };
}

// The corpus of the repository, parsed by CorpusSchema, generators expanded.
export function loadCorpus(): CorpusEntry[] {
  return CorpusSchema.parse(corpusFile).entries.map(expandEntry);
}
