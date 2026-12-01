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
