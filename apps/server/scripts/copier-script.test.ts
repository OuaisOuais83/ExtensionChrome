// Driven tests of the copy script of phase 08 (plan 08-06, UI-SPEC D127-D129, decisions C11 and
// C15): the constant COPIER_SCRIPT of src/ui/copier-script.ts, served at /assets/copier.js. workerd
// forbids code generation from strings, so these run in Node: each case builds a fresh node:vm
// context holding a small browser double, runs the real script text in it, drives a click and
// reads what the script did. The literal rules (no user-visible string, no HTML sink, no network,
// no storage) are checked on the script text itself.
//
// Run by Node 22 type stripping: node --test scripts/copier-script.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { createContext, runInContext } from "node:vm";
import { COPIER_SCRIPT } from "../src/ui/copier-script.ts";

const SOURCE_FILE = readFileSync(
  path.join(import.meta.dirname, "..", "src", "ui", "copier-script.ts"),
  "utf8",
);

const PHRASE = "Lis mes messages HopBrief.";
const OK = "Copié.";
const ECHEC = "Copie impossible. Sélectionnez le texte, puis copiez-le.";
const HASH = "a".repeat(63) + "b";

// Lets every promise chain of the script run to its end.
async function settle(): Promise<void> {
  for (let round = 0; round < 4; round += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

interface Span {
  dataset: { etat?: string };
  hidden: boolean;
}

interface Control {
  button: {
    hidden: boolean;
    dataset: Record<string, string>;
    handlers: Array<() => void>;
  };
  repos: Span;
  fait: Span;
  status: { textContent: string };
  target: Record<string, unknown>;
  selected: () => number;
  ranges: () => number;
}

interface Options {
  // Absent clipboard, or a clipboard without writeText.
  clipboard?: "none" | "no-write" | "ok" | "reject";
  kind?: "textarea" | "code";
  // The button asks for a target id that does not exist.
  missingTarget?: boolean;
  // The status element does not exist.
  missingStatus?: boolean;
}

interface Harness {
  control: Control;
  written: string[];
  timers: Array<{ ms: number; run: () => void; cleared: boolean }>;
  click(): Promise<void>;
  fire(): void;
}

function load(options: Options = {}): Harness {
  const { clipboard = "ok", kind = "textarea" } = options;
  const written: string[] = [];
  const timers: Harness["timers"] = [];
  let selected = 0;
  let rangesAdded = 0;

  const repos: Span = { dataset: { etat: "repos" }, hidden: false };
  const fait: Span = { dataset: { etat: "fait" }, hidden: true };
  // The visually hidden suffix inside « repos » carries no data-etat.
  const suffix: Span = { dataset: {}, hidden: false };
  const status = { textContent: "" };
  const text = kind === "textarea" ? PHRASE : HASH;
  const target: Record<string, unknown> =
    kind === "textarea"
      ? {
          tagName: "TEXTAREA",
          value: text,
          textContent: "ignored by the script",
          select() {
            selected += 1;
          },
        }
      : { tagName: "CODE", textContent: text };

  const button = {
    hidden: true,
    dataset: {
      copier: options.missingTarget ? "absent" : "t",
      copierStatut: options.missingStatus ? "absent-statut" : "t-statut",
      copierOk: OK,
      copierEchec: ECHEC,
    } as Record<string, string>,
    handlers: [] as Array<() => void>,
    addEventListener(type: string, handler: () => void) {
      if (type === "click") {
        button.handlers.push(handler);
      }
    },
    getElementsByTagName(tag: string) {
      return tag === "span" ? [repos, suffix, fait] : [];
    },
  };
  // A button of another family, never touched.
  const other = {
    hidden: false,
    dataset: {} as Record<string, string>,
    handlers: [] as Array<() => void>,
    addEventListener() {
      other.handlers.push(() => {});
    },
    getElementsByTagName() {
      return [];
    },
  };

  const document = {
    getElementsByTagName(tag: string) {
      return tag === "button" ? [other, button] : [];
    },
    getElementById(id: string) {
      if (id === "t" && !options.missingTarget) {
        return target;
      }
      if (id === "t-statut" && !options.missingStatus) {
        return status;
      }
      return null;
    },
    createRange() {
      return {
        selectNodeContents() {
          rangesAdded += 1;
        },
      };
    },
  };
  const selection = {
    removeAllRanges() {},
    addRange() {},
  };

  const clip =
    clipboard === "none"
      ? undefined
      : clipboard === "no-write"
        ? {}
        : {
            writeText(value: string) {
              written.push(value);
              return clipboard === "reject"
                ? Promise.reject(new Error("denied"))
                : Promise.resolve();
            },
          };
  const navigator = clip === undefined ? {} : { clipboard: clip };

  const context = {
    document,
    navigator,
    getSelection: () => selection,
    setTimeout(run: () => void, ms: number) {
      timers.push({ ms, run, cleared: false });
      return timers.length;
    },
    clearTimeout(id: number) {
      const timer = timers[id - 1];
      if (timer) {
        timer.cleared = true;
      }
    },
  };
  runInContext(COPIER_SCRIPT, createContext(context));

  return {
    control: {
      button,
      repos,
      fait,
      status,
      target,
      selected: () => selected,
      ranges: () => rangesAdded,
    },
    written,
    timers,
    async click() {
      for (const handler of button.handlers) {
        handler();
      }
      await settle();
    },
    fire() {
      for (const timer of timers) {
        if (!timer.cleared) {
          timer.run();
        }
      }
    },
  };
}

describe("copier.js: reveal", () => {
  it("shows the hidden button once the clipboard can write", () => {
    const h = load();
    assert.equal(h.control.button.hidden, false);
    assert.equal(h.control.button.handlers.length, 1);
  });

  it("changes nothing without the clipboard API, and throws nothing", () => {
    for (const clipboard of ["none", "no-write"] as const) {
      const h = load({ clipboard });
      assert.equal(h.control.button.hidden, true, clipboard);
      assert.equal(h.control.button.handlers.length, 0, clipboard);
      assert.equal(h.timers.length, 0, clipboard);
    }
  });

  it("leaves a button whose target does not exist hidden", () => {
    const h = load({ missingTarget: true });
    assert.equal(h.control.button.hidden, true);
    assert.equal(h.control.button.handlers.length, 0);
  });

  it("never touches a button that carries no data-copier", () => {
    const h = load();
    assert.equal(h.control.status.textContent, "");
  });
});

describe("copier.js: copy", () => {
  it("copies the textarea value exactly, swaps the labels and announces the server sentence", async () => {
    const h = load();
    await h.click();
    assert.deepEqual(h.written, [PHRASE]);
    assert.equal(h.control.repos.hidden, true);
    assert.equal(h.control.fait.hidden, false);
    assert.equal(h.control.status.textContent, OK);
  });

  it("restores the labels and clears the announcement after 2000 ms", async () => {
    const h = load();
    await h.click();
    assert.equal(h.timers.length, 1);
    assert.equal(h.timers[0]?.ms, 2000);
    h.fire();
    assert.equal(h.control.repos.hidden, false);
    assert.equal(h.control.fait.hidden, true);
    assert.equal(h.control.status.textContent, "");
  });

  it("clears the previous timer when clicked again within the delay", async () => {
    const h = load();
    await h.click();
    await h.click();
    assert.equal(h.timers.length, 2);
    assert.equal(h.timers[0]?.cleared, true);
    assert.equal(h.timers[1]?.cleared, false);
    assert.deepEqual(h.written, [PHRASE, PHRASE]);
  });

  it("copies the text content of a code element exactly", async () => {
    const h = load({ kind: "code" });
    await h.click();
    assert.deepEqual(h.written, [HASH]);
    assert.equal(h.control.status.textContent, OK);
  });
});

describe("copier.js: failure", () => {
  it("selects the textarea, announces the failure sentence and keeps the labels", async () => {
    const h = load({ clipboard: "reject" });
    await h.click();
    assert.equal(h.control.selected(), 1);
    assert.equal(h.control.status.textContent, ECHEC);
    assert.equal(h.control.repos.hidden, false);
    assert.equal(h.control.fait.hidden, true);
    assert.equal(h.timers.length, 0);
  });

  it("selects the contents of a code element through a range", async () => {
    const h = load({ clipboard: "reject", kind: "code" });
    await h.click();
    assert.equal(h.control.ranges(), 1);
    assert.equal(h.control.status.textContent, ECHEC);
  });

  it("does not throw when the status element is missing", async () => {
    const h = load({ missingStatus: true });
    await h.click();
    assert.deepEqual(h.written, [PHRASE]);
    const failing = load({ clipboard: "reject", missingStatus: true });
    await failing.click();
    assert.equal(failing.control.selected(), 1);
  });
});

// ---------------------------------------------------------------------------------------------
// Literal rules (decisions C11 and C15)
// ---------------------------------------------------------------------------------------------

// Every quoted string of a script, comments and regular expression literals skipped.
function literals(source: string): string[] {
  const found: string[] = [];
  let at = 0;
  let last = "";
  while (at < source.length) {
    const ch = source[at] ?? "";
    const next = source[at + 1] ?? "";
    if (ch === "/" && next === "/") {
      while (at < source.length && source[at] !== "\n") {
        at += 1;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = source.indexOf("*/", at + 2);
      at = end < 0 ? source.length : end + 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      let value = "";
      let cursor = at + 1;
      while (cursor < source.length && source[cursor] !== ch) {
        if (source[cursor] === "\\") {
          value += source[cursor] ?? "";
          cursor += 1;
        }
        value += source[cursor] ?? "";
        cursor += 1;
      }
      found.push(value);
      at = cursor + 1;
      last = ch;
      continue;
    }
    if (!/\s/.test(ch)) {
      last = ch;
    }
    at += 1;
  }
  return found;
}

// Identifiers, tag names, data attribute names and ids only: never a sentence.
const LITERAL_SHAPE = /^[A-Za-z0-9_-]*$/;
const KNOWN_LITERALS = new Set([
  "button",
  "span",
  "click",
  "TEXTAREA",
  "repos",
  "fait",
]);

describe("literal rules", () => {
  it("reads strings, skipping comments", () => {
    const sample = ['// "in a comment"', 'const a = "one";', "const b = 'two';"];
    assert.deepEqual(literals(sample.join("\n")), ["one", "two"]);
  });

  it("holds only identifier-shaped literals, from a closed list", () => {
    const found = literals(COPIER_SCRIPT);
    assert.deepEqual(
      found.filter((value) => !LITERAL_SHAPE.test(value)),
      [],
    );
    assert.deepEqual(
      found.filter((value) => !KNOWN_LITERALS.has(value)),
      [],
    );
  });

  it("holds no user-visible word, no URL", () => {
    for (const value of literals(COPIER_SCRIPT)) {
      assert.equal(/^(https?:)?\/\//.test(value), false, value);
      assert.equal(/\s/.test(value), false, value);
      assert.equal(/Copi|Lis |http/.test(value), false, value);
    }
  });

  const FORBIDDEN: Array<[string, RegExp]> = [
    ["innerHTML", /innerHTML/],
    ["outerHTML", /outerHTML/],
    ["insertAdjacentHTML", /insertAdjacentHTML/],
    ["innerText", /innerText/],
    ["document.write", /document\s*\.\s*write/],
    ["eval", /\beval\b/],
    ["Function", /\bFunction\b/],
    ["execCommand", /execCommand/],
    ["fetch", /\bfetch\b/],
    ["XMLHttpRequest", /XMLHttpRequest/],
    ["sendBeacon", /sendBeacon/],
    ["WebSocket", /WebSocket/],
    ["localStorage", /localStorage/],
    ["sessionStorage", /sessionStorage/],
    ["indexedDB", /indexedDB/],
    ["cookie", /cookie/],
    ["setAttribute on", /setAttribute\s*\(\s*["']on/],
    ["setTimeout with a string", /setTimeout\s*\(\s*["'`]/],
    ["import()", /\bimport\s*\(/],
    ["template substitution", /\$\{/],
    ["backtick", /`/],
    ["backslash", /\\/],
  ];
  for (const [label, pattern] of FORBIDDEN) {
    it(`the script holds no ${label}`, () => {
      assert.equal(pattern.test(COPIER_SCRIPT), false);
    });
  }

  it("is ASCII only and a plain IIFE", () => {
    for (const ch of COPIER_SCRIPT) {
      assert.ok(ch.charCodeAt(0) < 128, "non-ASCII character");
    }
    assert.match(COPIER_SCRIPT.trim(), /^\(function \(\) \{/);
    assert.match(COPIER_SCRIPT.trim(), /\}\)\(\);$/);
  });

  it("writes text through textContent only and finds elements by id or tag", () => {
    assert.match(COPIER_SCRIPT, /textContent/);
    for (const forbidden of [/querySelector/, /classList/, /className/]) {
      assert.equal(forbidden.test(COPIER_SCRIPT), false, String(forbidden));
    }
  });

  it("the TypeScript file exports a String.raw constant and names none of the banned tokens", () => {
    assert.match(SOURCE_FILE, /export const COPIER_SCRIPT = String\.raw`/);
    for (const token of [
      "innerHTML",
      "execCommand",
      "eval(",
      "new Function",
      "fetch(",
    ]) {
      assert.equal(SOURCE_FILE.includes(token), false, token);
    }
  });
});
