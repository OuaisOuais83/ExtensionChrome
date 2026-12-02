// Plan 09-02 (decision S6, threat T-09-09): the bounded Myers line diff of packages/shared. Reused
// by the version section of a skill preview (09-09) and by BRIEF-01 in phase 10.
import { type DiffOp, diffLines, splitLines } from "@relay/shared";
import { describe, expect, it } from "vitest";

const join = (lines: string[]) => lines.join("\n");

function mustDiff(oldText: string, newText: string, maxEdits?: number) {
  const result = diffLines(
    oldText,
    newText,
    maxEdits === undefined ? undefined : { maxEdits },
  );
  if (!result.ok) {
    throw new Error("expected a diff");
  }
  return result;
}

// Rebuilds both texts from the operations: the only property that proves a diff correct.
function rebuild(ops: DiffOp[]): { oldLines: string[]; newLines: string[] } {
  return {
    oldLines: ops.filter((op) => op.op !== "add").map((op) => op.text),
    newLines: ops.filter((op) => op.op !== "del").map((op) => op.text),
  };
}

describe("splitLines", () => {
  it("drops the final LF only, keeps inner blank lines and gives [] for the empty text", () => {
    expect(splitLines("")).toEqual([]);
    expect(splitLines("a")).toEqual(["a"]);
    expect(splitLines("a\n")).toEqual(["a"]);
    expect(splitLines("a\n\n")).toEqual(["a", ""]);
    expect(splitLines("a\nb\nc\n")).toEqual(["a", "b", "c"]);
    expect(splitLines("\n")).toEqual([""]);
  });
});

describe("diffLines", () => {
  it("marks every line of two identical texts as same, with both line numbers", () => {
    const result = mustDiff("a\nb\nc\n", "a\nb\nc\n");
    expect(result.edits).toBe(0);
    expect(result.ops).toEqual([
      { op: "same", text: "a", oldLine: 1, newLine: 1 },
      { op: "same", text: "b", oldLine: 2, newLine: 2 },
      { op: "same", text: "c", oldLine: 3, newLine: 3 },
    ]);
  });

  it("returns no operation for two empty texts", () => {
    expect(mustDiff("", "")).toEqual({ ok: true, ops: [], edits: 0 });
  });

  it("marks every line add when the old text is empty", () => {
    const result = mustDiff("", "x\ny\n");
    expect(result.edits).toBe(2);
    expect(result.ops).toEqual([
      { op: "add", text: "x", newLine: 1 },
      { op: "add", text: "y", newLine: 2 },
    ]);
  });

  it("marks every line del when the new text is empty", () => {
    const result = mustDiff("x\ny\n", "");
    expect(result.edits).toBe(2);
    expect(result.ops).toEqual([
      { op: "del", text: "x", oldLine: 1 },
      { op: "del", text: "y", oldLine: 2 },
    ]);
  });

  it("finds exactly 5 edits between ABCABBA and CBABAC (Myers 1986)", () => {
    const result = mustDiff(
      join(["A", "B", "C", "A", "B", "B", "A"]),
      join(["C", "B", "A", "B", "A", "C"]),
    );
    expect(result.edits).toBe(5);
    expect(result.ops.filter((op) => op.op !== "same")).toHaveLength(5);
    const rebuilt = rebuild(result.ops);
    expect(rebuilt.oldLines).toEqual(["A", "B", "C", "A", "B", "B", "A"]);
    expect(rebuilt.newLines).toEqual(["C", "B", "A", "B", "A", "C"]);
  });

  it("numbers lines from 1: del and same carry oldLine, add and same carry newLine", () => {
    const result = mustDiff("a\nb\nc\nd\n", "a\nc\nX\nd\n");
    expect(result.ops).toEqual([
      { op: "same", text: "a", oldLine: 1, newLine: 1 },
      { op: "del", text: "b", oldLine: 2 },
      { op: "same", text: "c", oldLine: 3, newLine: 2 },
      { op: "add", text: "X", newLine: 3 },
      { op: "same", text: "d", oldLine: 4, newLine: 4 },
    ]);
    expect(result.edits).toBe(2);
  });

  it("emits a deletion before the matching addition when a line is replaced", () => {
    const result = mustDiff("a\nold\nz\n", "a\nnew\nz\n");
    expect(result.ops.map((op) => op.op)).toEqual([
      "same",
      "del",
      "add",
      "same",
    ]);
  });

  it("treats a changed final newline as no change (the canonical text always ends with one)", () => {
    expect(mustDiff("a\nb", "a\nb\n").edits).toBe(0);
  });

  it("keeps blank lines as lines", () => {
    const result = mustDiff("a\n\nb\n", "a\nb\n");
    expect(result.ops.map((op) => op.op)).toEqual(["same", "del", "same"]);
    expect(result.ops[1]?.text).toBe("");
  });

  it("diffs 3 000 lines with one change into one del and one add, quickly", () => {
    const base = Array.from({ length: 3000 }, (_, index) => `ligne ${index}`);
    const changed = base.slice();
    changed[1500] = "ligne modifiée";
    const started = performance.now();
    const result = mustDiff(join(base), join(changed));
    const elapsed = performance.now() - started;
    expect(result.edits).toBe(2);
    expect(result.ops.filter((op) => op.op === "del")).toHaveLength(1);
    expect(result.ops.filter((op) => op.op === "add")).toHaveLength(1);
    expect(result.ops).toHaveLength(3001);
    expect(elapsed).toBeLessThan(200);
  });

  it("diffs 3 000 lines with a change at the very start and the very end quickly", () => {
    const base = Array.from({ length: 3000 }, (_, index) => `l${index}`);
    const changed = base.slice();
    changed[0] = "début";
    changed[2999] = "fin";
    const started = performance.now();
    const result = mustDiff(join(base), join(changed));
    expect(result.edits).toBe(4);
    expect(performance.now() - started).toBeLessThan(200);
  });

  it("refuses 2 001 changes with maxEdits 2 000", () => {
    const left = Array.from({ length: 2001 }, (_, index) => `a${index}`);
    const right = Array.from({ length: 2001 }, (_, index) => `b${index}`);
    // Every line differs: 2 001 deletions and 2 001 additions, far above the bound.
    expect(diffLines(join(left), join(right), { maxEdits: 2000 })).toEqual({
      ok: false,
      reason: "too_many_changes",
    });
  });

  it("refuses at 2 001 edits and accepts at exactly 2 000 (the default bound)", () => {
    const base = Array.from({ length: 2000 }, (_, index) => `n${index}`);
    expect(mustDiff("", join(base)).edits).toBe(2000);
    expect(diffLines("", join([...base, "one more"]))).toEqual({
      ok: false,
      reason: "too_many_changes",
    });
    expect(diffLines(join([...base, "one more"]), "")).toEqual({
      ok: false,
      reason: "too_many_changes",
    });
  });

  it("applies a small bound given by the caller", () => {
    expect(diffLines("a\nb\nc\n", "x\ny\nz\n", { maxEdits: 5 })).toEqual({
      ok: false,
      reason: "too_many_changes",
    });
    expect(mustDiff("a\nb\n", "a\nc\n", 2).edits).toBe(2);
  });

  it("stays fast when two 100 000-byte texts differ everywhere (refused before a trace is built)", () => {
    const left = Array.from({ length: 20_000 }, (_, index) => `a${index % 10}`);
    const right = Array.from(
      { length: 20_000 },
      (_, index) => `b${index % 10}`,
    );
    const started = performance.now();
    const result = diffLines(join(left), join(right));
    expect(result).toEqual({ ok: false, reason: "too_many_changes" });
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it("reconstructs both texts for a pseudo-random edit script", () => {
    // A deterministic generator: no flaky seed.
    let state = 12345;
    const next = () => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return state;
    };
    for (let round = 0; round < 40; round += 1) {
      const left = Array.from({ length: 30 }, () => `v${next() % 6}`);
      const right = left.slice();
      for (let edit = 0; edit < 6; edit += 1) {
        const at = next() % right.length;
        if (next() % 2 === 0) {
          right.splice(at, 1);
        } else {
          right.splice(at, 0, `w${next() % 6}`);
        }
      }
      const result = mustDiff(join(left), join(right));
      const rebuilt = rebuild(result.ops);
      expect(rebuilt.oldLines).toEqual(left);
      expect(rebuilt.newLines).toEqual(right);
      expect(result.edits).toBe(
        result.ops.filter((op) => op.op !== "same").length,
      );
      // The script is minimal: it cannot be longer than the 6 edits that produced the text.
      expect(result.edits).toBeLessThanOrEqual(6);
    }
  });
});
