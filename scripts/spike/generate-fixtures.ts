// Pins the expected measurements of the spike reference corpora (PLAT-01).
//   node scripts/spike/generate-fixtures.ts           writes fixtures/spike/expected.json
//   node scripts/spike/generate-fixtures.ts --check   exits 1 naming the size that drifted
// Runs on Node type-stripping: packages/shared/src is erasable TypeScript with explicit .ts imports.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  generateSpikeCorpus,
  measureText,
  SPIKE_CORPUS_SEED,
  SPIKE_CORPUS_SIZES,
} from "../../packages/shared/src/index.ts";

const GENERATED_BY = "scripts/spike/generate-fixtures.ts";
const MEASURED_KEYS = [
  "codePoints",
  "utf16Length",
  "utf8Bytes",
  "lines",
  "sha256",
] as const;

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const check = args.includes("--check");
// Optional override, used to prove that --check fails on an altered file.
const fileFlag = args.indexOf("--file");
const target = resolve(
  fileFlag === -1
    ? resolve(root, "fixtures/spike/expected.json")
    : (args[fileFlag + 1] ?? ""),
);

const expected: Record<string, unknown> = {
  seed: SPIKE_CORPUS_SEED,
  generatedBy: GENERATED_BY,
};
for (const size of SPIKE_CORPUS_SIZES) {
  expected[String(size)] = await measureText(generateSpikeCorpus(size));
}

if (!check) {
  writeFileSync(target, `${JSON.stringify(expected, null, 2)}\n`);
  console.log(`wrote ${target}`);
  process.exit(0);
}

type Measured = Record<(typeof MEASURED_KEYS)[number], unknown>;
let committed: Record<string, unknown>;
try {
  committed = JSON.parse(readFileSync(target, "utf8"));
} catch (error) {
  console.error(`cannot read ${target}: ${(error as Error).message}`);
  process.exit(1);
}

const drifted: string[] = [];
if (committed.seed !== SPIKE_CORPUS_SEED) {
  drifted.push("seed");
}
for (const size of SPIKE_CORPUS_SIZES) {
  const fresh = expected[String(size)] as Measured;
  const stored = committed[String(size)] as Partial<Measured> | undefined;
  for (const key of MEASURED_KEYS) {
    if (stored?.[key] !== fresh[key]) {
      drifted.push(`${size}.${key}`);
    }
  }
}
if (drifted.length > 0) {
  console.error(`drift detected for corpus size: ${drifted.join(", ")}`);
  process.exit(1);
}
console.log(`ok: expected.json matches the generator (${target})`);
