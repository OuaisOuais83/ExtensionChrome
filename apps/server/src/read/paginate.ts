// How a long message reaches Claude (plan 04-03, decision R6). The page count is a pure function of
// the stored size, so the list and the reader always agree on it; each page is a slice of the
// original that is cut at a blank line when it can be, sanitised on its own, then capped.

// A page holds about this many characters of the original; the cut may move back by up to the
// window to land on a blank line, so a slice never exceeds target + window = 30 000.
export const PAGE_TARGET_CHARS = 28_000;
export const PAGE_CUT_WINDOW = 2_000;

// ceil(size_chars / 28 000), at least 1. size_chars is the stored count of the canonical text.
export function pageCount(sizeChars: number): number {
  return Math.max(1, Math.ceil(sizeChars / PAGE_TARGET_CHARS));
}

// Nothing sent to Claude exceeds these, whatever the sender wrote: dense text (CJK, emoji, code)
// carries many tokens per character, and the sanitiser can make a text longer than it was
// (research Pitfall 2: `![` repeated 20 000 times becomes about 180 000 characters).
export const PAGE_MAX_CHARS = 40_000;
export const PAGE_MAX_BYTES = 48_000;

// The last line of a page that was cut by a cap. The characters ⟦ ⟧ occur only in model-facing text.
export const TRUNCATION_MARKER =
  "⟦page tronquée : contenu neutralisé trop volumineux ; texte complet sur la page web⟧";

// The body of a canonical text: what follows the title line and the blank line after it. The
// title travels on its own line of the envelope.
export function bodyOf(canonical: string): string {
  const firstBreak = canonical.indexOf("\n\n");
  return firstBreak === -1 ? "" : canonical.slice(firstBreak + 2);
}

// Page `part` (1-based) of `pages`, cut on code points so that a surrogate pair is never split.
// The target is T = ceil(length / pages). Cut k lands at the end of the last blank line in
// (k * T - window, k * T], else at the end of the last newline there, else at k * T. A cut is never
// before the previous one. The first page starts at 0, the last ends at the length, so the slices
// always join back into the body, and none exceeds T + window.
export function slicePage(body: string, pages: number, part: number): string {
  if (pages <= 1) {
    return body;
  }
  const cps = Array.from(body);
  const length = cps.length;
  const target = Math.ceil(length / pages);
  const cuts: number[] = [0];
  for (let k = 1; k <= Math.min(part, pages - 1); k += 1) {
    const previous = cuts[k - 1] as number;
    const high = Math.min(k * target, length);
    const low = Math.max(high - PAGE_CUT_WINDOW + 1, previous + 1);
    let blank = -1;
    let newline = -1;
    for (let index = high; index >= low; index -= 1) {
      if (cps[index - 1] === "\n") {
        if (newline === -1) {
          newline = index;
        }
        if (cps[index - 2] === "\n") {
          blank = index;
          break;
        }
      }
    }
    cuts.push(
      Math.max(
        previous,
        blank !== -1 ? blank : newline !== -1 ? newline : high,
      ),
    );
  }
  const start = cuts[part - 1] ?? length;
  const end = part >= pages ? length : (cuts[part] ?? length);
  return cps.slice(start, end).join("");
}

function utf8Length(codePoint: number): number {
  if (codePoint < 0x80) {
    return 1;
  }
  if (codePoint < 0x800) {
    return 2;
  }
  return codePoint < 0x10000 ? 3 : 4;
}

export interface PageLimits {
  maxChars?: number;
  maxBytes?: number;
}

// A page that fits both caps is returned unchanged. Otherwise it is the longest prefix that, with a
// newline and the truncation marker appended, still fits both. The caller lowers the limits by the
// size of the envelope around the page, so that the whole answer stays within them.
export function capPage(
  text: string,
  limits: PageLimits = {},
): { text: string; truncated: boolean } {
  const maxChars = limits.maxChars ?? PAGE_MAX_CHARS;
  const maxBytes = limits.maxBytes ?? PAGE_MAX_BYTES;
  const total = new TextEncoder().encode(text).length;
  if (text.length <= maxChars && total <= maxBytes) {
    // UTF-16 units are never fewer than code points: the character cap is met.
    return { text, truncated: false };
  }
  const cps = Array.from(text);
  if (cps.length <= maxChars && total <= maxBytes) {
    return { text, truncated: false };
  }
  const tail = `\n${TRUNCATION_MARKER}`;
  const charBudget = maxChars - Array.from(tail).length;
  const byteBudget = maxBytes - new TextEncoder().encode(tail).length;
  let chars = 0;
  let size = 0;
  let end = 0;
  for (const ch of cps) {
    const next = utf8Length(ch.codePointAt(0) as number);
    if (chars + 1 > charBudget || size + next > byteBudget) {
      break;
    }
    chars += 1;
    size += next;
    end += 1;
  }
  // A cut right after a zero-width joiner would leave an invisible character with nothing to join:
  // it is dropped with the cut (found by the assume-breach corpus, plan 04-11).
  while (end > 0 && cps[end - 1] === "\u200d") {
    end -= 1;
  }
  return { text: `${cps.slice(0, end).join("")}${tail}`, truncated: true };
}
