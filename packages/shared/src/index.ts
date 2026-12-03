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
export type { ActionRefusal, ActionRule } from "./brief-actions.ts";
export {
  ACTION_LIMITS,
  ACTIONS_HEADING,
  validateActions,
} from "./brief-actions.ts";
export type {
  BriefTemplate,
  TemplateField,
  TemplateFieldSpec,
  TemplateId,
  TemplateRefusal,
} from "./brief-templates.ts";
export {
  BRIEF_TEMPLATES,
  checkTemplate,
  isTemplateId,
  TEMPLATE_FIELDS,
  TEMPLATE_IDS,
  templateSkeleton,
} from "./brief-templates.ts";
export { CONFIDENTIALITY_STATEMENT_FR } from "./confidentiality.ts";
export type { DiffOp, DiffResult } from "./line-diff.ts";
export { DEFAULT_MAX_EDITS, diffLines, splitLines } from "./line-diff.ts";
export type { TextMeasurement } from "./measure.ts";
export { measureText } from "./measure.ts";
export type {
  MessageContent,
  ReplyContent,
  ReplyRefusal,
  SkillContent,
} from "./reply.ts";
export {
  BRIEF_ACTIONS_CANON_VERSION,
  canonicalContent,
  canonicalReplyMarkdown,
  canonVersionOf,
  REPLY_CANON_VERSION,
  REPLY_LIMITS,
  sealedPayloadOf,
  validateReply,
} from "./reply.ts";
export type { ListNameRefusal } from "./send-list.ts";
export {
  LIST_NAME_LIMITS,
  listNameKey,
  validateListName,
} from "./send-list.ts";
export type {
  ClaudeCodeView,
  ParsedSkill,
  PowerField,
  SkillRefusal,
  SkillRule,
  SkillValidation,
} from "./skill.ts";
export {
  canonicalSkillMarkdown,
  claudeCodeView,
  claudeCodeViewRefusal,
  POWER_FIELDS,
  RESERVED_SKILL_NAMES,
  RESERVED_SKILL_PREFIXES,
  SKILL_CANON_VERSION,
  SKILL_LIMITS,
  SKILL_RULES,
  STANDARD_FIELDS,
  validateSkill,
} from "./skill.ts";
export type { SkillFlag, SkillFlagCode } from "./skill-scan.ts";
export { SKILL_FLAG_CODES, scanSkill } from "./skill-scan.ts";
export {
  findLastMarker,
  generateSpikeCorpus,
  SPIKE_CORPUS_SEED,
  SPIKE_CORPUS_SIZES,
} from "./spike-corpus.ts";
export type { StoredZipInput } from "./stored-zip.ts";
export { crc32, dosDateTime, storedZip } from "./stored-zip.ts";
