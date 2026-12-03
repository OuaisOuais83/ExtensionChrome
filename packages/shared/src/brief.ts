// Canonical serialisation of a brief (plan 03-01). One pure function shared by the server, and
// later by the extension and the site, so that the text a recipient reads, copies and hashes is
// byte-for-byte the text the sender's receipt hashed. Erasable TypeScript only (no enum,
// namespace or parameter property): Node type-stripping runs the shared package directly.

export interface Brief {
  title: string;
  objective: string;
  context: string;
  decisions: string;
  constraints: string;
  openQuestions: string;
}

// Bounds of a brief, in Unicode code points (never UTF-16 units: an emoji counts once). Decision
// Q3 of phase 3: these are constants, retuned after the 01-07 measurements, not a schema change.
// bodyTotal covers the five body fields; the title is not part of it.
export const BRIEF_LIMITS = {
  title: { min: 3, max: 120 },
  objective: { min: 1, max: 2000 },
  context: { min: 1, max: 12000 },
  decisions: { min: 1, max: 4000 },
  constraints: { min: 1, max: 3000 },
  openQuestions: { min: 1, max: 3000 },
  bodyTotal: 20000,
} as const;

// French wording of each field, used by every refusal text so that Claude can name the field to
// its user without ever repeating what was submitted.
export const BRIEF_FIELD_LABELS: Record<keyof Brief, string> = {
  title: "titre",
  objective: "objectif",
  context: "contexte",
  decisions: "décisions",
  constraints: "contraintes",
  openQuestions: "questions ouvertes",
};

export type BriefRefusal = {
  field: keyof Brief | "total";
  reason:
    | "empty"
    | "too_short"
    | "too_long"
    | "multiline"
    | "control_character"
    | "malformed_unicode"
    // A body field carries a line that is exactly the heading of the actions part of canonical
    // version 4 (quick fix 2026-12-03, finding 4): refused so that no brief without actions has the
    // canonical text, hence the receipt hash, of a different brief with actions.
    | "reserved_heading";
};

// The heading line of the actions part of the canonical text of version 4 (reply.ts). Defined here,
// re-exported by brief-actions.ts as ACTIONS_HEADING, so that the rule of a brief field can refuse
// it without an import cycle.
export const ACTIONS_HEADING_LINE = "## Actions à suivre";

const FIELD_ORDER: readonly (keyof Brief)[] = [
  "title",
  "objective",
  "context",
  "decisions",
  "constraints",
  "openQuestions",
];

const BODY_FIELDS: readonly (keyof Brief)[] = [
  "objective",
  "context",
  "decisions",
  "constraints",
  "openQuestions",
];

// C0 except tab (0x09) and line feed (0x0A), DEL and the C1 range. Format characters (bidi
// controls, zero-width, tags) are deliberately not here: the page marks them visibly (03-08).
export function hasControlCharacter(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charCodeAt(index);
    if (
      (unit < 0x20 && unit !== 0x09 && unit !== 0x0a) ||
      (unit >= 0x7f && unit <= 0x9f)
    ) {
      return true;
    }
  }
  return false;
}

export function codePointLength(text: string): number {
  let count = 0;
  for (const _ of text) {
    count += 1;
  }
  return count;
}

// The exact rule of a brief. Newlines are normalised first (part of canonical serialisation v1,
// research Pitfall 7), so a CRLF counts as one character here and in the hash. Unicode is never
// normalised and no format character is stripped. A refusal names a field and a reason only,
// never a submitted value.
export function validateBrief(
  input: Brief,
): { ok: true; brief: Brief } | { ok: false; refusal: BriefRefusal } {
  const brief: Brief = {
    title: normaliseNewlines(input.title),
    objective: normaliseNewlines(input.objective),
    context: normaliseNewlines(input.context),
    decisions: normaliseNewlines(input.decisions),
    constraints: normaliseNewlines(input.constraints),
    openQuestions: normaliseNewlines(input.openQuestions),
  };
  const lengths = new Map<keyof Brief, number>();
  for (const field of FIELD_ORDER) {
    const value = brief[field];
    if (!value.isWellFormed()) {
      return { ok: false, refusal: { field, reason: "malformed_unicode" } };
    }
    if (hasControlCharacter(value)) {
      return { ok: false, refusal: { field, reason: "control_character" } };
    }
    if (field === "title" && value.includes("\n")) {
      return { ok: false, refusal: { field, reason: "multiline" } };
    }
    if (value.trim().length === 0) {
      return { ok: false, refusal: { field, reason: "empty" } };
    }
    const length = codePointLength(value);
    const { min, max } = BRIEF_LIMITS[field];
    if (length < min) {
      return { ok: false, refusal: { field, reason: "too_short" } };
    }
    if (length > max) {
      return { ok: false, refusal: { field, reason: "too_long" } };
    }
    if (
      field !== "title" &&
      value.split("\n").some((line) => line === ACTIONS_HEADING_LINE)
    ) {
      return { ok: false, refusal: { field, reason: "reserved_heading" } };
    }
    lengths.set(field, length);
  }
  let total = 0;
  for (const field of BODY_FIELDS) {
    total += lengths.get(field) ?? 0;
  }
  if (total > BRIEF_LIMITS.bodyTotal) {
    return { ok: false, refusal: { field: "total", reason: "too_long" } };
  }
  return { ok: true, brief };
}

// Stored with every message (message.canon_v). A change of the layout below needs a new value.
export const CANON_VERSION = 1;

// CRLF and a lone CR become LF before anything is hashed: a textarea normalises them anyway, so
// a copy would otherwise never match the hash (research Pitfall 7). No Unicode normalisation.
export function normaliseNewlines(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

// Always starts with "# " (a textarea drops a leading newline) and contains LF only.
export function canonicalBriefMarkdown(brief: Brief): string {
  return [
    `# ${normaliseNewlines(brief.title)}`,
    "",
    "## Objectif",
    normaliseNewlines(brief.objective),
    "",
    "## Contexte",
    normaliseNewlines(brief.context),
    "",
    "## Décisions",
    normaliseNewlines(brief.decisions),
    "",
    "## Contraintes",
    normaliseNewlines(brief.constraints),
    "",
    "## Questions ouvertes",
    normaliseNewlines(brief.openQuestions),
    "",
  ].join("\n");
}

export interface BriefDigest {
  sha256: string;
  sizeChars: number;
  sizeBytes: number;
}

// SHA-256 over the UTF-8 bytes, lowercase hex; size in code points and in bytes.
export async function briefDigest(text: string): Promise<BriefDigest> {
  const bytes = new TextEncoder().encode(text);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  let sha256 = "";
  for (const byte of hash) {
    sha256 += byte.toString(16).padStart(2, "0");
  }
  return { sha256, sizeChars: [...text].length, sizeBytes: bytes.length };
}
