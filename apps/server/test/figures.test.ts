// The four isometric line figures (plan 07-06, UI-SPEC « Isometric line illustration system », D112,
// D115). The module holds literal path strings; this test holds the generator that produced them
// (the isometric projection and the box lists of the UI-SPEC) and recomputes every layer, so a hand
// edit of one shape fails the suite. The generator is embedded here, never in the module.
import { describe, expect, it } from "vitest";
import {
  FIG_PATHS,
  FigEmpty,
  FigFiable,
  FigSimple,
  FigSur,
} from "../src/ui/figures.tsx";

const C = Math.cos(Math.PI / 6);

function r(n: number): number {
  return Math.round(n * 10) / 10;
}

type Point = string;
type Projection = (x: number, y: number, z: number) => Point;

function projection(ox: number, oy: number, s: number): Projection {
  return (x, y, z) =>
    `${r(ox + (x - y) * C * s)} ${r(oy + (x + y) * 0.5 * s - z * s)}`;
}

function poly(points: Point[]): string {
  return `M${points.join("L")}Z`;
}

function line(a: Point, b: Point): string {
  return `M${a}L${b}`;
}

function box(
  P: Projection,
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  h: number,
): string {
  const x1 = x + w;
  const y1 = y + d;
  const z1 = z + h;
  return (
    poly([P(x, y, z1), P(x1, y, z1), P(x1, y1, z1), P(x, y1, z1)]) +
    poly([P(x1, y, z), P(x1, y1, z), P(x1, y1, z1), P(x1, y, z1)]) +
    poly([P(x, y1, z), P(x1, y1, z), P(x1, y1, z1), P(x, y1, z1)])
  );
}

function textLines(
  P: Projection,
  x: number,
  y: number,
  z: number,
  w: number,
  n: number,
  gap: number,
  inset: number,
): string {
  let out = "";
  for (let i = 0; i < n; i += 1) {
    const yy = y + inset + i * gap;
    const len = i === n - 1 ? w * 0.55 : w - 2 * inset;
    out += line(P(x + inset, yy, z), P(x + inset + len, yy, z));
  }
  return out;
}

function generated() {
  const simple = projection(101, 64, 22);
  const fiable = projection(71, 50, 19);
  const surP = projection(120, 76, 20);
  const emptyP = projection(42, 17, 7);
  const V = (x: number, y: number, z: number) => surP(5 * x, 5 * y, 2.6 * z);

  let hop = "";
  for (let i = 0; i <= 24; i += 1) {
    const t = i / 24;
    hop += `${i === 0 ? "M" : "L"}${fiable(1.7 + 5 * t, 1.7, 0.9 + 3.2 * 4 * t * (1 - t))}`;
  }

  const edge = (a: number[], b: number[]) =>
    line(
      V(a[0] ?? 0, a[1] ?? 0, a[2] ?? 0),
      V(b[0] ?? 0, b[1] ?? 0, b[2] ?? 0),
    );
  const visible: [number[], number[]][] = [
    [
      [1, 0, 0],
      [1, 1, 0],
    ],
    [
      [0, 1, 0],
      [1, 1, 0],
    ],
    [
      [1, 0, 0],
      [1, 0, 1],
    ],
    [
      [0, 1, 0],
      [0, 1, 1],
    ],
    [
      [1, 1, 0],
      [1, 1, 1],
    ],
    [
      [0, 0, 1],
      [1, 0, 1],
    ],
    [
      [0, 0, 1],
      [0, 1, 1],
    ],
    [
      [1, 0, 1],
      [1, 1, 1],
    ],
    [
      [0, 1, 1],
      [1, 1, 1],
    ],
  ];
  const hidden: [number[], number[]][] = [
    [
      [0, 0, 0],
      [1, 0, 0],
    ],
    [
      [0, 0, 0],
      [0, 1, 0],
    ],
    [
      [0, 0, 0],
      [0, 0, 1],
    ],
  ];

  return {
    simple: {
      line:
        box(simple, 0, 0, 0, 6, 4, 0.5) +
        box(simple, 1.2, 0.8, 0.5, 3.4, 2.4, 0.12),
      faint: [
        [4.6, 0.8],
        [4.6, 3.2],
        [1.2, 3.2],
      ]
        .map(([x, y]) =>
          line(simple(x ?? 0, y ?? 0, 0.62), simple(x ?? 0, y ?? 0, 2.6)),
        )
        .join(""),
      accent:
        box(simple, 1.2, 0.8, 2.6, 3.4, 2.4, 0.12) +
        textLines(simple, 1.2, 0.8, 2.72, 3.4, 3, 0.55, 0.6),
    },
    fiable: {
      line:
        box(fiable, 0, 0, 0, 3.4, 3.4, 0.5) +
        box(fiable, 6, 0, 0, 3.4, 3.4, 0.5) +
        box(fiable, 0.6, 0.6, 0.5, 2.2, 2.2, 0.12) +
        box(fiable, 6.6, 0.6, 0.5, 2.2, 2.2, 0.12) +
        textLines(fiable, 0.6, 0.6, 0.62, 2.2, 3, 0.5, 0.45) +
        textLines(fiable, 6.6, 0.6, 0.62, 2.2, 3, 0.5, 0.45),
      accent: hop,
    },
    sur: {
      line: visible.map(([a, b]) => edge(a, b)).join(""),
      faint: hidden.map(([a, b]) => edge(a, b)).join(""),
      accent:
        box(surP, 1.3, 1.3, 0.35, 2.4, 2.4, 0.12) +
        textLines(surP, 1.3, 1.3, 0.47, 2.4, 3, 0.5, 0.5),
    },
    empty: {
      line: box(emptyP, 0, 0, 0, 6, 4, 0.5),
      faint: box(emptyP, 1.2, 0.8, 0.5, 3.4, 2.4, 0.12),
    },
  };
}

// Literals copied from the UI-SPEC table: they guard the generator itself.
const SPEC_EMPTY_LINE =
  "M42 13.5L78.4 34.5L54.1 48.5L17.8 27.5ZM78.4 38L54.1 52L54.1 48.5L78.4 34.5ZM17.8 31L54.1 52L54.1 48.5L17.8 27.5Z";
const SPEC_EMPTY_FAINT =
  "M44.4 19.7L65 31.6L50.5 40L29.9 28.1ZM65 32.4L50.5 40.8L50.5 40L65 31.6ZM29.9 28.9L50.5 40.8L50.5 40L29.9 28.1Z";
const SPEC_SIMPLE_LINE =
  "M101 53L215.3 119L139.1 163L24.8 97ZM215.3 130L139.1 174L139.1 163L215.3 119ZM24.8 108L139.1 174L139.1 163L24.8 97ZM108.6 72.4L173.4 109.8L127.7 136.2L62.9 98.8ZM173.4 112.4L127.7 138.8L127.7 136.2L173.4 109.8ZM62.9 101.4L127.7 138.8L127.7 136.2L62.9 98.8Z";

function pathsOf(markup: string): { cls: string; d: string; attrs: string }[] {
  return [...markup.matchAll(/<path ([^>]*)\/?>/g)].map((m) => {
    const attrs = m[1] ?? "";
    return {
      attrs,
      cls: /class="([^"]*)"/.exec(attrs)?.[1] ?? "",
      d: /\bd="([^"]*)"/.exec(attrs)?.[1] ?? "",
    };
  });
}

const RENDERS = {
  simple: String(FigSimple()),
  fiable: String(FigFiable()),
  sur: String(FigSur()),
  empty: String(FigEmpty()),
};

describe("the isometric figures", () => {
  it("embeds a generator that reproduces the UI-SPEC literals", () => {
    const g = generated();
    expect(g.empty.line).toBe(SPEC_EMPTY_LINE);
    expect(g.empty.faint).toBe(SPEC_EMPTY_FAINT);
    expect(g.simple.line).toBe(SPEC_SIMPLE_LINE);
  });

  it("holds exactly the strings the projection produces, for every figure and layer", () => {
    const g = generated();
    expect(FIG_PATHS.simple.faint === g.simple.faint).toBe(true);
    expect(FIG_PATHS.simple.line === g.simple.line).toBe(true);
    expect(FIG_PATHS.simple.accent === g.simple.accent).toBe(true);
    expect(FIG_PATHS.fiable.line === g.fiable.line).toBe(true);
    expect(FIG_PATHS.fiable.accent === g.fiable.accent).toBe(true);
    expect(FIG_PATHS.sur.faint === g.sur.faint).toBe(true);
    expect(FIG_PATHS.sur.line === g.sur.line).toBe(true);
    expect(FIG_PATHS.sur.accent === g.sur.accent).toBe(true);
    expect(FIG_PATHS.empty.faint === g.empty.faint).toBe(true);
    expect(FIG_PATHS.empty.line === g.empty.line).toBe(true);
  });

  it("declares no layer the figure does not have", () => {
    expect(Object.keys(FIG_PATHS.fiable).sort()).toEqual(["accent", "line"]);
    expect(Object.keys(FIG_PATHS.empty).sort()).toEqual(["faint", "line"]);
    expect(Object.keys(FIG_PATHS.simple).sort()).toEqual([
      "accent",
      "faint",
      "line",
    ]);
    expect(Object.keys(FIG_PATHS.sur).sort()).toEqual([
      "accent",
      "faint",
      "line",
    ]);
  });

  describe.each([
    ["simple", ["fig-faint", "fig-line", "fig-accent"]],
    ["fiable", ["fig-line", "fig-accent"]],
    ["sur", ["fig-faint", "fig-line", "fig-accent"]],
  ] as const)("the pillar figure %s", (name, order) => {
    const markup = RENDERS[name];

    it("is a decorative 240 x 200 svg", () => {
      expect(markup).toMatch(/^<svg /);
      expect(markup).toContain('class="fig"');
      expect(markup).toContain('viewBox="0 0 240 200"');
      expect(markup).toContain('aria-hidden="true"');
      expect(markup).toContain('focusable="false"');
      expect(markup).not.toContain("empty-figure");
    });

    it("draws faint, line, accent in that order, with one accent element", () => {
      expect(pathsOf(markup).map((p) => p.cls.replace(/ .*/, ""))).toEqual([
        ...order,
      ]);
      expect(markup.match(/fig-accent/g)).toHaveLength(1);
    });
  });

  it("renders the empty tray at 96 x 64 with a faint ghost then the line tray and no accent", () => {
    const markup = RENDERS.empty;
    expect(markup).toContain('class="fig empty-figure"');
    expect(markup).toContain('viewBox="0 0 96 64"');
    expect(markup).toContain('width="96"');
    expect(markup).toContain('height="64"');
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).toContain('focusable="false"');
    expect(pathsOf(markup).map((p) => p.cls)).toEqual([
      "fig-faint",
      "fig-line",
    ]);
    expect(markup).not.toContain("fig-accent");
  });

  it("gives the hop its dash pattern and fill none, and no other path any paint attribute", () => {
    const hop = pathsOf(RENDERS.fiable).find((p) => p.cls === "fig-accent");
    expect(hop?.attrs).toContain('fill="none"');
    expect(hop?.attrs).toContain('stroke-dasharray="3 3"');
    for (const [name, markup] of Object.entries(RENDERS)) {
      for (const p of pathsOf(markup)) {
        if (name === "fiable" && p.cls === "fig-accent") {
          continue;
        }
        expect(p.attrs.includes("fill="), `${name} ${p.cls}`).toBe(false);
        expect(p.attrs.includes("stroke"), `${name} ${p.cls}`).toBe(false);
        expect(p.attrs.includes("style"), `${name} ${p.cls}`).toBe(false);
      }
    }
  });

  it("carries no script, reference or inline style in any render", () => {
    for (const markup of Object.values(RENDERS)) {
      expect(markup.includes("<script")).toBe(false);
      expect(markup.includes("href")).toBe(false);
      expect(markup.includes("xlink")).toBe(false);
      expect(markup.includes("style")).toBe(false);
    }
  });
});
