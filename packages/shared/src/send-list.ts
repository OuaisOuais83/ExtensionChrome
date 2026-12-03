// The rule of the name of a send list (plan 10-01, decision G13) and the key that keeps two names
// apart. A list name is the owner's own label: stored in clear like a contact's chosen name, shown
// only to its owner, never in a log, an e-mail, a tool answer or a recipient's page. Erasable
// TypeScript only (no enum, namespace or parameter property).
import {
  codePointLength,
  hasControlCharacter,
  normaliseNewlines,
} from "./brief.ts";

// 1 to 60 code points, one line.
export const LIST_NAME_LIMITS = { min: 1, max: 60 } as const;

export type ListNameRefusal = {
  reason:
    | "empty"
    | "too_long"
    | "multiline"
    | "control_character"
    | "malformed_unicode";
};

// Same order of checks as a one-line brief field. The accepted name is the trimmed one, so a name
// typed with surrounding blanks is stored without them. A refusal names a reason only.
export function validateListName(
  input: string,
): { ok: true; name: string } | { ok: false; refusal: ListNameRefusal } {
  const value = normaliseNewlines(input);
  if (!value.isWellFormed()) {
    return { ok: false, refusal: { reason: "malformed_unicode" } };
  }
  if (hasControlCharacter(value)) {
    return { ok: false, refusal: { reason: "control_character" } };
  }
  if (value.includes("\n")) {
    return { ok: false, refusal: { reason: "multiline" } };
  }
  const name = value.trim();
  if (name.length === 0) {
    return { ok: false, refusal: { reason: "empty" } };
  }
  const length = codePointLength(name);
  if (length < LIST_NAME_LIMITS.min) {
    return { ok: false, refusal: { reason: "empty" } };
  }
  if (length > LIST_NAME_LIMITS.max) {
    return { ok: false, refusal: { reason: "too_long" } };
  }
  return { ok: true, name };
}

// The comparison key of a list name (column name_key, UNIQUE per owner): NFC, lower-case, every run
// of whitespace collapsed to one space, trimmed. « Équipe  Marketing » and « équipe marketing » are
// the same list; « équipe » and « equipe » are not.
export function listNameKey(name: string): string {
  return name
    .normalize("NFC")
    .toLowerCase()
    .normalize("NFC")
    .replace(/\s+/gu, " ")
    .trim();
}
