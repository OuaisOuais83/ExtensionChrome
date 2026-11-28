// Erasable TypeScript only (no enum, namespace or parameter property): Node type-stripping runs
// these files directly from scripts/spike/generate-fixtures.ts.
export type { TextMeasurement } from "./measure.ts";
export { measureText } from "./measure.ts";
export {
  findLastMarker,
  generateSpikeCorpus,
  SPIKE_CORPUS_SEED,
  SPIKE_CORPUS_SIZES,
} from "./spike-corpus.ts";
