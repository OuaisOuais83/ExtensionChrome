// A line diff for two texts: Myers' O(ND) greedy algorithm (E. Myers, "An O(ND) Difference
// Algorithm and Its Variations", Algorithmica 1986) over arrays of lines, with a bound on the number
// of edits (plan 09-02, decision S6). Used to show what changes between two versions of a skill
// (09-09) and, in a later phase, between two briefs. Pure function, no dependency. The cost is
// bounded: a common prefix and suffix are removed first, the search stops at `maxEdits`, and above
// the bound the function answers too_many_changes before any trace is turned into operations.
// Erasable TypeScript only (no enum, namespace or parameter property).

export interface DiffOp {
  op: "same" | "add" | "del";
  text: string;
  // 1-based line of the old text: present on "same" and "del".
  oldLine?: number;
  // 1-based line of the new text: present on "same" and "add".
  newLine?: number;
}

export type DiffResult =
  | { ok: true; ops: DiffOp[]; edits: number }
  | { ok: false; reason: "too_many_changes" };

export const DEFAULT_MAX_EDITS = 2000;

// The lines of a text: split on LF after dropping one final LF; the empty text has no line. This is
// the line list the pages number and the flags point to.
export function splitLines(text: string): string[] {
  if (text === "") {
    return [];
  }
  return (text.endsWith("\n") ? text.slice(0, -1) : text).split("\n");
}

type Kind = "same" | "add" | "del";

export function diffLines(
  oldText: string,
  newText: string,
  options?: { maxEdits?: number },
): DiffResult {
  const maxEdits = options?.maxEdits ?? DEFAULT_MAX_EDITS;
  const oldLines = splitLines(oldText);
  const newLines = splitLines(newText);

  // Common prefix and suffix: they are never part of an edit.
  let prefix = 0;
  const shortest = Math.min(oldLines.length, newLines.length);
  while (prefix < shortest && oldLines[prefix] === newLines[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < shortest - prefix &&
    oldLines[oldLines.length - 1 - suffix] ===
      newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const a = oldLines.slice(prefix, oldLines.length - suffix);
  const b = newLines.slice(prefix, newLines.length - suffix);

  // A difference of length alone already costs that many edits.
  if (Math.abs(a.length - b.length) > maxEdits) {
    return { ok: false, reason: "too_many_changes" };
  }
  const middle = middleScript(a, b, maxEdits);
  if (middle === null) {
    return { ok: false, reason: "too_many_changes" };
  }

  const kinds: Kind[] = [];
  const texts: string[] = [];
  for (let index = 0; index < prefix; index += 1) {
    kinds.push("same");
    texts.push(oldLines[index] as string);
  }
  // Inside one run of edits every deletion comes before the additions (display order).
  let deletions: string[] = [];
  let additions: string[] = [];
  const flush = () => {
    for (const text of deletions) {
      kinds.push("del");
      texts.push(text);
    }
    for (const text of additions) {
      kinds.push("add");
      texts.push(text);
    }
    deletions = [];
    additions = [];
  };
  let edits = 0;
  for (const step of middle) {
    if (step.kind === "same") {
      flush();
      kinds.push("same");
      texts.push(step.text);
    } else if (step.kind === "del") {
      deletions.push(step.text);
      edits += 1;
    } else {
      additions.push(step.text);
      edits += 1;
    }
  }
  flush();
  for (let index = 0; index < suffix; index += 1) {
    kinds.push("same");
    texts.push(oldLines[oldLines.length - suffix + index] as string);
  }

  const ops: DiffOp[] = [];
  let oldLine = 0;
  let newLine = 0;
  for (let index = 0; index < kinds.length; index += 1) {
    const kind = kinds[index] as Kind;
    const text = texts[index] as string;
    if (kind === "same") {
      oldLine += 1;
      newLine += 1;
      ops.push({ op: "same", text, oldLine, newLine });
    } else if (kind === "del") {
      oldLine += 1;
      ops.push({ op: "del", text, oldLine });
    } else {
      newLine += 1;
      ops.push({ op: "add", text, newLine });
    }
  }
  return { ok: true, ops, edits };
}

// The edit script between two line arrays that share no prefix or suffix, or null above maxEdits.
function middleScript(
  a: string[],
  b: string[],
  maxEdits: number,
): { kind: Kind; text: string }[] | null {
  const n = a.length;
  const m = b.length;
  if (n === 0 || m === 0) {
    if (n + m > maxEdits) {
      return null;
    }
    return [
      ...a.map((text) => ({ kind: "del" as const, text })),
      ...b.map((text) => ({ kind: "add" as const, text })),
    ];
  }

  // Lines become small integers once, so the inner loop compares numbers, not strings.
  const ids = new Map<string, number>();
  const idOf = (line: string): number => {
    let id = ids.get(line);
    if (id === undefined) {
      id = ids.size;
      ids.set(line, id);
    }
    return id;
  };
  const left = Int32Array.from(a, idOf);
  const right = Int32Array.from(b, idOf);

  const limit = Math.min(maxEdits, n + m);
  const offset = limit + 1;
  // v[offset + k] is the furthest x reached on diagonal k = x - y.
  const v = new Int32Array(2 * limit + 3);
  // trace[d] holds the diagonals -d..d as they were before round d ran.
  const trace: Int32Array[] = [];
  let found = -1;
  for (let d = 0; d <= limit && found < 0; d += 1) {
    trace.push(v.slice(offset - d, offset + d + 1));
    for (let k = -d; k <= d; k += 2) {
      const below = v[offset + k - 1] as number;
      const above = v[offset + k + 1] as number;
      let x: number;
      if (k === -d || (k !== d && below < above)) {
        x = above; // down: an addition
      } else {
        x = below + 1; // right: a deletion
      }
      let y = x - k;
      while (x < n && y < m && left[x] === right[y]) {
        x += 1;
        y += 1;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        found = d;
        break;
      }
    }
  }
  if (found < 0) {
    return null;
  }

  // Backtrack from (n, m): each round either inserted or deleted one line, then a snake of equal
  // lines. The script is built in reverse and flipped at the end.
  const reversed: { kind: Kind; text: string }[] = [];
  let x = n;
  let y = m;
  for (let d = found; d > 0; d -= 1) {
    const previous = trace[d] as Int32Array;
    const k = x - y;
    const at = (diagonal: number): number => previous[diagonal + d] as number;
    const cameFromAbove = k === -d || (k !== d && at(k - 1) < at(k + 1));
    const previousK = cameFromAbove ? k + 1 : k - 1;
    const previousX = at(previousK);
    const previousY = previousX - previousK;
    while (x > previousX && y > previousY) {
      x -= 1;
      y -= 1;
      reversed.push({ kind: "same", text: a[x] as string });
    }
    if (cameFromAbove) {
      y -= 1;
      reversed.push({ kind: "add", text: b[y] as string });
    } else {
      x -= 1;
      reversed.push({ kind: "del", text: a[x] as string });
    }
  }
  // Round 0 is a snake only.
  while (x > 0 && y > 0) {
    x -= 1;
    y -= 1;
    reversed.push({ kind: "same", text: a[x] as string });
  }
  return reversed.reverse();
}
