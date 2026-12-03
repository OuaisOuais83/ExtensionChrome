// The rule of an action list attached to a brief (plan 10-01, decision G3). Actions are content
// written by the sender and sealed with the brief (canonical form version 4, reply.ts); the
// recipient ticks them on the web. One shared validator for the tool, the web composer and the
// send core. Erasable TypeScript only (no enum, namespace or parameter property): Node
// type-stripping runs the shared package directly.
import {
  ACTIONS_HEADING_LINE,
  codePointLength,
  hasControlCharacter,
  normaliseNewlines,
} from "./brief.ts";

// Bounds, in Unicode code points (an emoji counts once). An empty list is « no actions »; when
// present, 1 to 10 items of 1 to 300 code points each.
export const ACTION_LIMITS = {
  items: { max: 10 },
  item: { min: 1, max: 300 },
} as const;

// The heading of the actions part of the canonical text of version 4. A brief field may not carry
// it as a line of its own (validateBrief, « reserved_heading »).
export const ACTIONS_HEADING = ACTIONS_HEADING_LINE;

// Closed list of reasons, in the order the checks run for one item (the order of validateBrief):
// well-formed Unicode, control character, a line break, blank, then the bounds.
export type ActionRule =
  | "too_many"
  | "empty"
  | "too_long"
  | "multiline"
  | "control_character"
  | "malformed_unicode";

// A refusal names a rule and, for an item, its 1-based number: never the submitted text (threat
// T-10-02). `item` is absent for « too_many ».
export type ActionRefusal = { rule: ActionRule; item?: number };

// Newlines are normalised first (a CRLF is one line break, never a character), then the count is
// checked, then the items in order; the first failing item decides. A tab is allowed, like in a
// brief field; a line break inside an item is refused (« multiline »).
export function validateActions(
  input: readonly string[],
): { ok: true; actions: string[] } | { ok: false; refusal: ActionRefusal } {
  if (input.length > ACTION_LIMITS.items.max) {
    return { ok: false, refusal: { rule: "too_many" } };
  }
  const actions: string[] = [];
  for (const [index, raw] of input.entries()) {
    const item = index + 1;
    const value = normaliseNewlines(raw);
    if (!value.isWellFormed()) {
      return { ok: false, refusal: { rule: "malformed_unicode", item } };
    }
    if (hasControlCharacter(value)) {
      return { ok: false, refusal: { rule: "control_character", item } };
    }
    if (value.includes("\n")) {
      return { ok: false, refusal: { rule: "multiline", item } };
    }
    if (value.trim().length === 0) {
      return { ok: false, refusal: { rule: "empty", item } };
    }
    if (codePointLength(value) > ACTION_LIMITS.item.max) {
      return { ok: false, refusal: { rule: "too_long", item } };
    }
    actions.push(value);
  }
  return { ok: true, actions };
}
