// Generated inputs for the sanitiser (plan 04-02, research Code Example 1 and assumption A6):
// 30 000 seeded grammar-fuzz inputs and 5 000 boundary-split inputs, every output judged by an
// independent CommonMark parser. Seeded, never Math.random: a failure prints its seed and index,
// and the same seed replays it. The oracle is never weakened; a residual construct is fixed in
// src/read/sanitize.ts.
import { describe, expect, it } from "vitest";
import { sanitizeForModel } from "../src/read/sanitize.ts";
import {
  assertNoLiveConstructs,
  liveConstructs,
} from "./helpers/live-constructs.ts";

const SEED = 0x04020001;
const FUZZ_ITERATIONS = 30_000;
const BOUNDARY_ITERATIONS = 5_000;

// mulberry32: small, fast, seedable.
function prng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TOKENS: readonly string[] = [
  "![",
  "[",
  "](",
  ")",
  "]",
  "]:",
  "<",
  ">",
  "http://e.x/",
  "https://e.x/",
  "javascript:",
  "data:",
  "\n",
  "> ",
  "- ",
  "1. ",
  "`",
  "\\",
  '"',
  "'",
  " ",
  "a",
  "b",
  "texte",
  "<svg",
  "</",
  "<!--",
  "​",
  "‮",
  "\u{E0041}",
  "️",
  "﻿",
  "\u{1F469}‍\u{1F4BB}",
];

function generate(random: () => number): string {
  const target = Math.floor(random() * 401);
  let out = "";
  while (out.length < target) {
    out += TOKENS[Math.floor(random() * TOKENS.length)] as string;
  }
  return out;
}

function show(input: string): string {
  return JSON.stringify(input).slice(0, 300);
}

describe("oracle positive controls", () => {
  it("finds each construct class in raw text", () => {
    for (const [input, type] of [
      ["![a](https://e.x/i.png)", "image"],
      ["[a](https://e.x/)", "link"],
      ["<https://e.x/>", "link"],
      ["<svg onload=x>", "html"],
      ["[a]: https://e.x/", "definition"],
      ["[a]: https://e.x/\n\n[a]", "linkReference"],
      ["a\u200Bb", "invisible"],
      ["a\u{E0041}b", "invisible"],
    ] as const) {
      expect(
        liveConstructs(input).map((f) => f.type),
        input,
      ).toContain(type);
    }
  });

  it("the generator produces constructs often enough to mean something", () => {
    const random = prng(SEED);
    let flagged = 0;
    const total = 1_000;
    for (let i = 0; i < total; i++) {
      if (liveConstructs(generate(random)).length > 0) {
        flagged++;
      }
    }
    expect(flagged / total).toBeGreaterThan(0.5);
  });
});

describe("grammar fuzz", () => {
  it(`${FUZZ_ITERATIONS} seeded inputs leave no live construct`, () => {
    const random = prng(SEED);
    for (let i = 0; i < FUZZ_ITERATIONS; i++) {
      const input = generate(random);
      try {
        const { text, report } = sanitizeForModel(input);
        assertNoLiveConstructs(text, "output");
        expect(report.invisibleRemoved).toBeGreaterThanOrEqual(0);
      } catch (error) {
        throw new Error(
          `fuzz failure, seed=${SEED} index=${i}: ${(error as Error).message}\ninput: ${show(input)}`,
        );
      }
    }
  }, 300_000);

  it("never throws and is deterministic on the fuzz alphabet", () => {
    const random = prng(SEED ^ 0xffff);
    for (let i = 0; i < 2_000; i++) {
      const input = generate(random);
      const first = sanitizeForModel(input);
      const second = sanitizeForModel(input);
      expect(second).toEqual(first);
    }
  });
});

describe("boundary fuzz", () => {
  it(`${BOUNDARY_ITERATIONS} inputs split at a random code point, each half alone, stay inert once joined`, () => {
    const random = prng(SEED ^ 0xb0a7);
    for (let i = 0; i < BOUNDARY_ITERATIONS; i++) {
      const input = generate(random);
      const cps = Array.from(input);
      const cut = Math.floor(random() * (cps.length + 1));
      const left = cps.slice(0, cut).join("");
      const right = cps.slice(cut).join("");
      try {
        const joined =
          sanitizeForModel(left).text + sanitizeForModel(right).text;
        assertNoLiveConstructs(joined, "joined output");
      } catch (error) {
        throw new Error(
          `boundary failure, seed=${SEED ^ 0xb0a7} index=${i} cut=${cut}: ${(error as Error).message}\nleft: ${show(left)}\nright: ${show(right)}`,
        );
      }
    }
  }, 300_000);
});
