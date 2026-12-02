// Design invariants of phase 7 over the parsed stylesheet (UI-SPEC D99 shape rule and D100 « the
// Untrusted block stays unmistakable »). The page that holds text written by someone else must
// stay visually unlike anything we write: the control border token is reserved to controls and to
// that box, the sunken fill is reserved to it and two other recessed surfaces, its label strip is
// two-toned, and it never gets a shadow, a pill, an accent, a gradient or a filter. Shapes follow
// one written rule. These tests read /assets/relay.css only; they know no page.
import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { BASE } from "./helpers/oauth-flow.ts";

type Rule = { selectors: string[]; body: string };

async function stylesheet(): Promise<string> {
  const response = await SELF.fetch(`${BASE}/assets/relay.css`);
  expect(response.status).toBe(200);
  return response.text();
}

function withoutComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

// Removes every `@name ... { balanced }` block whose header matches and returns the removed bodies.
function takeAtBlocks(
  source: string,
  header: RegExp,
): { rest: string; bodies: string[] } {
  const bodies: string[] = [];
  let rest = "";
  let cursor = 0;
  const at = new RegExp(header.source, "g");
  for (let found = at.exec(source); found; found = at.exec(source)) {
    const open = source.indexOf("{", found.index);
    if (open === -1) break;
    let depth = 0;
    let close = open;
    for (; close < source.length; close++) {
      if (source[close] === "{") depth++;
      if (source[close] === "}") {
        depth--;
        if (depth === 0) break;
      }
    }
    rest += source.slice(cursor, found.index);
    bodies.push(source.slice(open + 1, close));
    cursor = close + 1;
    at.lastIndex = cursor;
  }
  rest += source.slice(cursor);
  return { rest, bodies };
}

// One entry per innermost `selectors { declarations }` block: @media and @supports bodies are
// included, @font-face and @keyframes bodies are kept apart.
function flatten(css: string): {
  rules: Rule[];
  keyframes: string[];
  forced: string[];
} {
  let source = withoutComments(css);
  source = takeAtBlocks(source, /@font-face\b/).rest;
  const keyframes = takeAtBlocks(source, /@keyframes\b/);
  source = keyframes.rest;
  // The forced-colours block overrides colours on purpose (system colours): it is read on its own
  // and left out of the author rules, so « the last declaration » means the author's value.
  const forcedBlocks = takeAtBlocks(
    source,
    /@media\s*\(\s*forced-colors\s*:\s*active\s*\)/,
  );
  const forced = forcedBlocks.bodies;
  source = forcedBlocks.rest;
  const rules: Rule[] = [];
  for (const match of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    rules.push({
      selectors: (match[1] ?? "").split(",").map((part) => part.trim()),
      body: match[2] ?? "",
    });
  }
  return { rules, keyframes: keyframes.bodies, forced };
}

function rulesOf(css: string): Rule[] {
  return flatten(css).rules;
}

function declarations(body: string): { property: string; value: string }[] {
  const found: { property: string; value: string }[] = [];
  for (const part of body.split(";")) {
    const colon = part.indexOf(":");
    if (colon === -1) continue;
    found.push({
      property: part.slice(0, colon).trim().toLowerCase(),
      value: part
        .slice(colon + 1)
        .trim()
        .replace(/\s+/g, " "),
    });
  }
  return found;
}

// The values of the base :root block (dark, holds every non-colour token), the first block wins.
function tokens(rules: Rule[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const rule of rules) {
    if (rule.selectors.includes(":root")) {
      for (const { property, value } of declarations(rule.body)) {
        if (property.startsWith("--") && !map.has(property)) {
          map.set(property, value);
        }
      }
    }
  }
  return map;
}

// Resolves every var(--x) of a value against the base block, following chains.
function resolve(value: string, known: Map<string, string>, depth = 0): string {
  if (depth > 8) return value;
  return value.replace(/var\((--[\w-]+)\)/g, (whole, name: string) => {
    const target = known.get(name);
    return target === undefined ? whole : resolve(target, known, depth + 1);
  });
}

// The subject of a selector is its last compound; pseudo-classes, pseudo-elements, attribute
// selectors and the arguments of :has() and :not() are ignored. A bare element name other than a
// control (the `div` of `.theme-switch > div`, the `img` of `.shot img`) is the visible part of
// the component it sits in, so its subject is that component's compound.
function subjectOf(selector: string): { classes: string[]; element: string } {
  let plain = selector;
  plain = plain.replace(/\[[^\]]*\]/g, "");
  for (let pass = 0; pass < 4; pass++) {
    plain = plain.replace(/\([^()]*\)/g, "");
  }
  plain = plain.replace(/::?[\w-]+/g, "");
  const compounds = plain.split(/[\s>+~]+/).filter((part) => part !== "");
  const last = compounds.at(-1) ?? "";
  const classesOf = (compound: string) =>
    [...compound.matchAll(/\.([\w-]+)/g)].map((match) => match[1] ?? "");
  const elementOf = (compound: string) =>
    /^[a-z][\w-]*/i.exec(compound)?.[0]?.toLowerCase() ?? "";
  const CONTROL_ELEMENTS = ["input", "textarea", "select", "button"];
  const own = classesOf(last);
  const element = elementOf(last);
  if (
    own.length === 0 &&
    element !== "" &&
    !CONTROL_ELEMENTS.includes(element)
  ) {
    const owner = compounds.at(-2) ?? "";
    return { classes: classesOf(owner), element };
  }
  return { classes: own, element };
}

function classesOfSelector(selector: string): string[] {
  return [...selector.matchAll(/\.([\w-]+)/g)].map((match) => match[1] ?? "");
}

// The control allow-list of D100, by class name.
const CONTROL_CLASS = [
  /^input(?:--[\w-]+)?$/,
  /^copyfield$/,
  /^btn(?:--[\w-]+)?$/,
  /^tag(?:--[\w-]+)?$/,
  /^choices?$/,
  /^choice-[\w-]+$/,
  /^theme-option$/,
  /^theme-switch$/,
  /^step-marker$/,
  /^nav-cta$/,
  /^marker$/,
  /^divider$/,
];
const CONTROL_ELEMENTS = ["input", "textarea", "select", "button"];

function isUntrustedClass(name: string): boolean {
  return name === "untrusted" || name.startsWith("untrusted-");
}

function isControlSubject(selector: string): boolean {
  const subject = subjectOf(selector);
  if (
    CONTROL_ELEMENTS.includes(subject.element) &&
    subject.classes.length === 0
  ) {
    return true;
  }
  return subject.classes.some(
    (name) =>
      isUntrustedClass(name) ||
      CONTROL_CLASS.some((pattern) => pattern.test(name)),
  );
}

// background and background-color are the properties a fill goes through.
function fillOf(body: string): string[] {
  return declarations(body)
    .filter(
      ({ property }) =>
        property === "background" || property === "background-color",
    )
    .map(({ value }) => value);
}

function lastValue(
  rules: Rule[],
  selector: string,
  property: string,
): string | undefined {
  let found: string | undefined;
  for (const rule of rules) {
    if (!rule.selectors.includes(selector)) continue;
    for (const entry of declarations(rule.body)) {
      if (entry.property === property) found = entry.value;
    }
  }
  return found;
}

describe("D100 invariant 1: the control border token is for controls and the Untrusted family", () => {
  const BORDER_PROPERTY = /^(?:border(?:-[a-z-]+)?|outline(?:-color)?)$/;

  it("uses var(--color-border) only on a control of the allow-list or on .untrusted*", async () => {
    const offenders: string[] = [];
    for (const rule of rulesOf(await stylesheet())) {
      const uses = declarations(rule.body).some(
        ({ property, value }) =>
          BORDER_PROPERTY.test(property) &&
          value.includes("var(--color-border)"),
      );
      if (!uses) continue;
      for (const selector of rule.selectors) {
        if (!isControlSubject(selector)) offenders.push(selector);
      }
    }
    expect(
      offenders,
      `selectors outside the control allow-list outlined with --color-border: ${offenders.join(" | ")}`,
    ).toEqual([]);
  });

  it("reads the subject of a selector the way the rule says (self-check of the parser)", () => {
    expect(isControlSubject(".nav .nav-cta::before")).toBe(true);
    expect(isControlSubject(".theme-switch > div")).toBe(true);
    expect(isControlSubject(".choice:has(input:focus-visible)")).toBe(true);
    expect(isControlSubject("input")).toBe(true);
    expect(isControlSubject(".card")).toBe(false);
    expect(isControlSubject(".alert")).toBe(false);
    expect(isControlSubject(".skip-link")).toBe(false);
    expect(isControlSubject(".card .btn")).toBe(true);
    expect(isControlSubject(".btn .card")).toBe(false);
    expect(isControlSubject(".card div")).toBe(false);
  });
});

describe("D100 invariant 2: the sunken fill is reserved", () => {
  // The screenshot frame is the img inside figure.shot (its own rule `.shot img`).
  const FRAME_SELECTORS = [".shot img"];

  it("fills only .untrusted*, the command block and the screenshot frame with var(--color-sunken)", async () => {
    const offenders: string[] = [];
    for (const rule of rulesOf(await stylesheet())) {
      if (
        !fillOf(rule.body).some((value) =>
          value.includes("var(--color-sunken)"),
        )
      ) {
        continue;
      }
      for (const selector of rule.selectors) {
        if (FRAME_SELECTORS.includes(selector)) continue;
        const subject = subjectOf(selector);
        const allowed = subject.classes.some(
          (name) =>
            isUntrustedClass(name) ||
            name === "cmd-block" ||
            name === "cmd" ||
            name === "shot",
        );
        if (!allowed) offenders.push(selector);
      }
    }
    expect(
      offenders,
      `selectors filled with --color-sunken outside the reserved set: ${offenders.join(" | ")}`,
    ).toEqual([]);
  });

  it("moves the hover fill of every control to var(--color-raised)", async () => {
    const hovers = rulesOf(await stylesheet()).flatMap((rule) =>
      rule.selectors
        .filter((selector) => selector.includes(":hover"))
        .map((selector) => ({ selector, fills: fillOf(rule.body) })),
    );
    for (const { selector, fills } of hovers) {
      for (const value of fills) {
        expect(
          value.includes("var(--color-sunken)"),
          `${selector} hover fill is ${value}`,
        ).toBe(false);
      }
    }
  });
});

describe("D100 invariant 3: the Untrusted box is two-toned", () => {
  it("puts the label strip on --color-raised above a 1px --color-rule hairline", async () => {
    const rules = rulesOf(await stylesheet());
    expect(lastValue(rules, ".untrusted-label", "background")).toBe(
      "var(--color-raised)",
    );
    expect(lastValue(rules, ".untrusted-label", "border-bottom")).toBe(
      "1px solid var(--color-rule)",
    );
  });

  it("keeps the body sunken, outlined with the control border, 8 px; the inline form 4 px", async () => {
    const rules = rulesOf(await stylesheet());
    expect(lastValue(rules, ".untrusted", "background")).toBe(
      "var(--color-sunken)",
    );
    expect(lastValue(rules, ".untrusted", "border")).toBe(
      "1px solid var(--color-border)",
    );
    expect(lastValue(rules, ".untrusted", "border-radius")).toBe(
      "var(--radius)",
    );
    expect(lastValue(rules, ".untrusted--inline", "border-radius")).toBe(
      "var(--radius-sm)",
    );
  });
});

// Review fix 1 (2026-12-02): on /messages/:id and /confirmer/:id the label band stopped 7 px short
// of the right border, because the global `p { max-width: var(--measure) }` capped it, and it
// drew its own top corners. The band spans the whole inner width on every surface; the outer
// frame alone owns the radius and clips what it holds.
describe("D100 invariant 3b: the label band spans the frame", () => {
  it("lifts the measure cap of the label paragraph and lets the frame clip its corners", async () => {
    const rules = rulesOf(await stylesheet());
    expect(lastValue(rules, ".untrusted-label", "max-width")).toBe("none");
    expect(lastValue(rules, ".untrusted", "overflow")).toBe("hidden");
    for (const property of [
      "border-radius",
      "border-start-start-radius",
      "border-start-end-radius",
      "border-top-left-radius",
      "border-top-right-radius",
    ]) {
      expect(
        lastValue(rules, ".untrusted-label", property),
        property,
      ).toBeUndefined();
    }
  });
});

// Review pass 2, fix 1 (2026-12-02): on /contacts at 1440 the declared-name badge floated above the
// text baseline. `.untrusted { overflow: hidden }` (pass 1) also reached the inline badge, and an
// inline-block whose overflow is not visible takes its bottom margin edge as its baseline. The
// frame keeps its clipping; the inline badge does not clip, sits on the baseline, and in a list row
// it takes its own line under the label (as on a phone), so the label never breaks before « vérifié ».
describe("D100 invariant 3c: the inline name badge sits on the line", () => {
  it("does not clip the inline badge, aligns it on the baseline and gives it its own line in a list row", async () => {
    const rules = rulesOf(await stylesheet());
    expect(lastValue(rules, ".untrusted", "overflow")).toBe("hidden");
    expect(lastValue(rules, ".untrusted--inline", "overflow")).toBe("visible");
    expect(lastValue(rules, ".untrusted--inline", "vertical-align")).toBe(
      "baseline",
    );
    expect(lastValue(rules, ".row-meta .untrusted--inline", "display")).toBe(
      "block",
    );
    expect(lastValue(rules, ".row-meta .untrusted--inline", "width")).toBe(
      "fit-content",
    );
  });
});

// Review pass 2 nice-to-have (2026-12-02): with « · N caractères » kept together, the line of an
// invitation row broke inside its date (« … 2026 à / 03:06 »). A date of a list row never splits;
// the words before it and the « · » segment after it wrap around it.
describe("a date in a list row never splits", () => {
  it("keeps the time element of .row-meta on one line", async () => {
    const rules = rulesOf(await stylesheet());
    expect(lastValue(rules, ".row-meta time", "white-space")).toBe("nowrap");
  });
});

// Review pass 2 nice-to-have (2026-12-02): at 375 px the second line of « Écrit par …, contenu non
// vérifié » wrapped under the icon. The band hangs the icon: every line of the text starts after it.
describe("the label band hangs its icon", () => {
  it("indents the band by the icon and its gap, and pulls the first line back over the icon", async () => {
    const rules = rulesOf(await stylesheet());
    const HANG = "var(--icon-size) + var(--space-2)";
    expect(lastValue(rules, ".untrusted-label", "text-indent")).toBe(
      `calc((${HANG}) * -1)`,
    );
    const starts = rules
      .filter((rule) => rule.selectors.includes(".untrusted-label"))
      .flatMap((rule) => declarations(rule.body))
      .filter(({ property }) => property === "padding-inline-start")
      .map(({ value }) => value);
    expect(starts).toEqual([
      `calc(var(--space-4) + ${HANG})`,
      `calc(var(--space-6) + ${HANG})`,
    ]);
    expect(
      lastValue(rules, ".untrusted-label .icon", "margin-inline-end"),
    ).toBe("var(--space-2)");
  });
});

// Review pass 2 nice-to-have (2026-12-02): the address of the sender or recipient (security text)
// broke at its hyphen at 375 px. Each half is a box that wraps inside only when it is wider than the
// line, and never hyphenates.
describe("an address breaks before « @ », not at its hyphen", () => {
  it("draws each half of the address as a wrapping inline box", async () => {
    const rules = rulesOf(await stylesheet());
    expect(lastValue(rules, ".addr-part", "display")).toBe("inline-block");
    expect(lastValue(rules, ".addr-part", "max-width")).toBe("100%");
    expect(lastValue(rules, ".addr-part", "hyphens")).toBe("none");
  });
});

// Review nice-to-have (2026-12-02): a link-style button (« Retour aux messages », « Voir
// l'installation ») sat centred in the reading column while every other line starts on the left.
describe("link-style buttons start on the left of their column", () => {
  it("does not stretch or centre .btn--link", async () => {
    const rules = rulesOf(await stylesheet());
    expect(lastValue(rules, ".btn--link", "justify-self")).toBe("start");
    expect(lastValue(rules, ".btn--link", "justify-content")).toBe(
      "flex-start",
    );
    expect(lastValue(rules, ".btn--link", "text-align")).toBe("start");
  });
});

describe("D100 invariant 4: nothing on the Untrusted family is decorated", () => {
  it("sets no shadow, pill radius, accent colour, gradient, filter or text shadow on a selector that involves .untrusted*", async () => {
    const css = await stylesheet();
    const known = tokens(rulesOf(css));
    const problems: string[] = [];
    for (const rule of rulesOf(css)) {
      const involved = rule.selectors.filter((selector) =>
        classesOfSelector(selector).some(isUntrustedClass),
      );
      if (involved.length === 0) continue;
      for (const { property, value } of declarations(rule.body)) {
        const resolved = resolve(value, known);
        const at = `${involved.join(", ")} { ${property}: ${value} }`;
        if (property === "box-shadow" && value !== "none") problems.push(at);
        if (property === "text-shadow") problems.push(at);
        if (property === "filter" || property === "backdrop-filter") {
          problems.push(at);
        }
        if (property.startsWith("border") && property.endsWith("radius")) {
          if (/999px|9999px/.test(resolved) || /\b50%/.test(resolved)) {
            problems.push(at);
          }
        }
        if (/var\(--color-accent(?:-hover|-ink)?\)/.test(value))
          problems.push(at);
        if (/gradient\(/.test(value)) problems.push(at);
      }
    }
    expect(problems, problems.join(" | ")).toEqual([]);
  });
});

describe("D99 shape lock", () => {
  // selector as written in the stylesheet, expected radius token, whether the class exists today.
  const PILL = "var(--radius-pill)";
  const BOX = "var(--radius)";
  const LARGE = "var(--radius-lg)";
  const SMALL = "var(--radius-sm)";
  const LOCK: { selector: string; radius: string; required: boolean }[] = [
    { selector: ".btn", radius: PILL, required: true },
    { selector: ".tag", radius: PILL, required: true },
    { selector: ".nav .nav-cta::before", radius: PILL, required: true },
    { selector: ".theme-option::before", radius: PILL, required: true },
    { selector: ".theme-switch > div", radius: PILL, required: true },
    { selector: ".skip-link", radius: PILL, required: true },
    { selector: ".chat-tool", radius: PILL, required: false },
    { selector: ".input", radius: BOX, required: true },
    { selector: ".copyfield", radius: BOX, required: true },
    // The command block is the .cmd box inside the .cmd-block wrapper.
    { selector: ".cmd", radius: BOX, required: true },
    { selector: ".untrusted", radius: BOX, required: true },
    { selector: ".shot img", radius: BOX, required: true },
    { selector: ".card", radius: LARGE, required: true },
    { selector: ".alert", radius: LARGE, required: true },
    { selector: ".details", radius: LARGE, required: true },
    { selector: ".choice", radius: LARGE, required: true },
    { selector: ".demo", radius: LARGE, required: false },
    { selector: ".chat-msg--user", radius: LARGE, required: false },
    { selector: ".marker", radius: SMALL, required: true },
    { selector: ".untrusted--inline", radius: SMALL, required: true },
  ];

  it("gives every component the radius of its shape class", async () => {
    const rules = rulesOf(await stylesheet());
    const wrong: string[] = [];
    for (const { selector, radius, required } of LOCK) {
      const value = lastValue(rules, selector, "border-radius");
      if (value === undefined) {
        if (required) wrong.push(`${selector} declares no border-radius`);
        continue;
      }
      if (value !== radius)
        wrong.push(`${selector} is ${value}, expected ${radius}`);
    }
    expect(wrong, wrong.join(" | ")).toEqual([]);
  });

  it("keeps the radius tokens at 8 px, 4 px, 12 px and the pill", async () => {
    const known = tokens(rulesOf(await stylesheet()));
    expect(known.get("--radius")).toBe("0.5rem");
    expect(known.get("--radius-sm")).toBe("0.25rem");
    expect(known.get("--radius-lg")).toBe("0.75rem");
    expect(known.get("--radius-pill")).toBe("999px");
  });
});

describe("accent reserved, motion, no decoration", () => {
  it("fills with the accent only on .btn--primary (the completed step marker of the install guide takes --color-ok as built, no accent fill)", async () => {
    const offenders: string[] = [];
    for (const rule of rulesOf(await stylesheet())) {
      const accent = fillOf(rule.body).some((value) =>
        /var\(--color-accent(?:-hover)?\)/.test(value),
      );
      if (!accent) continue;
      for (const selector of rule.selectors) {
        if (!subjectOf(selector).classes.includes("btn--primary")) {
          offenders.push(selector);
        }
      }
    }
    expect(
      offenders,
      `accent fill outside .btn--primary: ${offenders.join(" | ")}`,
    ).toEqual([]);
  });

  it("has no gradient, backdrop filter, blur or text shadow anywhere", async () => {
    const css = withoutComments(await stylesheet());
    expect(css).not.toMatch(/gradient\(/);
    expect(css).not.toMatch(/backdrop-filter/);
    expect(css).not.toMatch(/blur\(/);
    expect(css).not.toMatch(/text-shadow/);
  });

  it("animates only opacity and transform in every @keyframes body", async () => {
    const { keyframes } = flatten(await stylesheet());
    for (const body of keyframes) {
      for (const frame of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        for (const { property } of declarations(frame[2] ?? "")) {
          expect(
            ["opacity", "transform", "animation-timing-function"],
            `@keyframes frame « ${(frame[1] ?? "").trim()} » sets ${property}`,
          ).toContain(property);
        }
      }
    }
  });
});

describe("forced colours (UI-SPEC Accessibility)", () => {
  it("gives .untrusted, .card, .tag and the theme group a real border in CanvasText and the focus ring Highlight", async () => {
    const { forced } = flatten(await stylesheet());
    expect(
      forced.length,
      "a @media (forced-colors: active) block",
    ).toBeGreaterThan(0);
    const rules = forced.flatMap((body) => rulesOf(body));
    const bordered = (selector: string) =>
      rules.some(
        (rule) =>
          rule.selectors.includes(selector) &&
          declarations(rule.body).some(
            ({ property, value }) =>
              property === "border" && /\b1px solid CanvasText\b/.test(value),
          ),
      );
    for (const selector of [
      ".untrusted",
      ".card",
      ".tag",
      ".theme-switch > div",
    ]) {
      expect(bordered(selector), `${selector} keeps a CanvasText border`).toBe(
        true,
      );
    }
    const ring = rules.some(
      (rule) =>
        rule.selectors.includes(":focus-visible") &&
        declarations(rule.body).some(
          ({ property, value }) =>
            property === "outline-color" && value === "Highlight",
        ),
    );
    expect(ring, "the focus ring is Highlight").toBe(true);
  });
});
