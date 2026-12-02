// Erasable TypeScript only (no enum, namespace or parameter property): Node type-stripping runs
// these files directly from scripts/spike/generate-fixtures.ts.
export type { Brief, BriefDigest, BriefRefusal } from "./brief.ts";
export {
  BRIEF_FIELD_LABELS,
  BRIEF_LIMITS,
  briefDigest,
  CANON_VERSION,
  canonicalBriefMarkdown,
  normaliseNewlines,
  validateBrief,
} from "./brief.ts";
export { CONFIDENTIALITY_STATEMENT_FR } from "./confidentiality.ts";
export type { TextMeasurement } from "./measure.ts";
export { measureText } from "./measure.ts";
export type {
  MessageContent,
  ReplyContent,
  ReplyRefusal,
} from "./reply.ts";
export {
  canonicalContent,
  canonicalReplyMarkdown,
  canonVersionOf,
  REPLY_CANON_VERSION,
  REPLY_LIMITS,
  sealedPayloadOf,
  validateReply,
} from "./reply.ts";
export {
  findLastMarker,
  generateSpikeCorpus,
  SPIKE_CORPUS_SEED,
  SPIKE_CORPUS_SIZES,
} from "./spike-corpus.ts";
