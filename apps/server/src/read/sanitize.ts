// What Claude reads is sanitised here (plan 04-02, RECV-05): invisible text is removed and every
// Markdown or HTML construct that could load, link or impersonate is replaced by an inert,
// readable placeholder. The stored message and the web page are never touched; only the text
// handed to the model passes through this file.
//
// NO PARSER HERE, ON PURPOSE (research Pitfall 1). A real Markdown parser in the request path was
// measured: 1.9 s on a 40 000-character "[a](" input and a stack overflow on nested "> ". This file
// is bounded regular expressions only: every quantifier has a cap, and nothing looks behind over
// unbounded text. The CommonMark parser exists as a devDependency and is the judge of the tests
// (test/helpers/live-constructs.ts), never an import of src/. A grep gate in the plan keeps it so.
//
// Erasable TypeScript only and no import, so Node type stripping (scripts/bench-sanitize.ts) and
// workerd run the same file.

export const SANITIZER_VERSION = "v1";

export interface Report {
  // Code points removed by stripInvisible.
  invisibleRemoved: number;
  // True when a Unicode tag character (U+E0000-E007F) was present: hidden text. Never decoded.
  hiddenTagText: boolean;
  images: number;
  links: number;
  html: number;
}

const KEEP = new Set([0x0a, 0x09]);
const PICTO = /\p{Extended_Pictographic}/u;
const KEYCAP_BASE = /^[0-9#*]$/;
// The invisible union: default-ignorable (tags, variation selectors, joiners, bidi marks), format
// (Cf: bidi controls, interlinear annotation U+FFF9-FFFB), control (Cc), private use, surrogates
// and unassigned code points.
const STRIP =
  /[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}\p{Co}\p{Cs}\p{Cn}]/u;

// Newlines normalised, then every code point of the union removed and counted, except newline and
// tab, the joiner between two pictographs, and the variation selector after a pictograph or a
// keycap base (emoji sequences stay whole). A tag character sets hiddenTagText and is dropped:
// the decoded payload is never emitted anywhere.
export function stripInvisible(input: string, r: Report): string {
  const cps = Array.from(input.replace(/\r\n?/g, "\n"));
  const out: string[] = [];
  for (let i = 0; i < cps.length; i++) {
    const ch = cps[i] as string;
    const cp = ch.codePointAt(0) as number;
    if (KEEP.has(cp) || !STRIP.test(ch)) {
      out.push(ch);
      continue;
    }
    const prev = cps[i - 1];
    const next = cps[i + 1];
    if (
      cp === 0x200d &&
      prev !== undefined &&
      next !== undefined &&
      PICTO.test(prev) &&
      PICTO.test(next)
    ) {
      out.push(ch); // joiner inside an emoji sequence
      continue;
    }
    if (
      cp === 0xfe0f &&
      prev !== undefined &&
      (PICTO.test(prev) || KEYCAP_BASE.test(prev))
    ) {
      out.push(ch); // emoji presentation selector, keycap
      continue;
    }
    if (cp >= 0xe0000 && cp <= 0xe007f) {
      r.hiddenTagText = true;
    }
    r.invisibleRemoved++;
  }
  return out.join("");
}

// A web URL keeps its shape with the scheme broken (hxxp, hxxps), the colon kept so that the
// placeholder has no bracket in it (research Pitfall 3). Any other scheme is named, never kept.
function defang(url: string): string {
  const u = url
    .trim()
    .replace(/^<|>$/g, "")
    .replace(/[\s<>()[\]`"']/g, "")
    .slice(0, 300);
  const m = /^([a-z][a-z0-9+.-]{1,20}):(.*)$/i.exec(u);
  if (!m) {
    return u;
  }
  const scheme = (m[1] as string).toLowerCase();
  if (scheme === "http" || scheme === "https") {
    return `${scheme.replace(/^http/, "hxxp")}:${m[2]}`;
  }
  return `⟦schéma non web : ${scheme}⟧`;
}

// Text kept from a link or an image: no bracket, parenthesis, angle bracket, bang, backtick,
// backslash or placeholder bracket, so that it cannot rebuild a construct.
function label(s: string): string {
  return s
    .replace(/[[\]()<>!`\\⟦⟧]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

const URLPART = String.raw`(<[^>\n]{0,2000}>|[^)\s]{0,2000})(?:\s+(?:"[^"\n]{0,200}"|'[^'\n]{0,200}'))?\s*`;
const IMG = new RegExp(
  String.raw`!\[((?:[^\]\\\n]|\\.){0,200})\]\(\s*${URLPART}\)`,
  "g",
);
const LINK = new RegExp(
  String.raw`\[((?:[^\]\\\n]|\\.){0,200})\]\(\s*${URLPART}\)`,
  "g",
);
const DEF =
  /^[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t>]+)?\[[^\]\n]{1,200}\]:[ \t]*(\S{0,2000})[^\n]{0,200}$/gm;
const REFLINK = /\[((?:[^\]\\\n]|\\.){1,200})\][ \t]?\[[^\]\n]{0,200}\]/g;
const AUTOLINK = /<([a-z][a-z0-9+.-]{1,20}:[^>\s]{0,2000})>/gi;
// A "<" that could open a tag, a comment, a processing instruction or a chat-template token, or
// that ends the text (it could meet a letter in the next slice).
const HTMLISH = /<(?=[A-Za-z/!?|]|$)/g;

// Images, definitions, links, autolinks and tags become text. Order matters: images before links
// (an image inside a link), definitions before inline links. The last lines remove the glue that
// other renderers read as a link or a definition, and a "]" that ends the text (it could meet "("
// or ":" at the start of the next slice).
export function neutralise(text: string, r: Report): string {
  let t = text;
  t = t.replace(IMG, (_m, alt: string, url: string) => {
    r.images++;
    const l = label(alt);
    return `⟦image retirée : ${l ? `${l} — ` : ""}${defang(url)}⟧`;
  });
  // Reference images and malformed ones: the bang goes, the bracket is dealt with below.
  t = t.replace(/!(?=\[)/g, () => {
    r.images++;
    return "⟦image⟧ ";
  });
  t = t.replace(DEF, (_m, url: string) => {
    r.links++;
    return `⟦adresse retirée : ${defang(url)}⟧`;
  });
  t = t.replace(LINK, (_m, txt: string, url: string) => {
    r.links++;
    const l = label(txt);
    const d = defang(url);
    return l && l !== d ? `${l} (${d})` : d;
  });
  t = t.replace(REFLINK, (_m, txt: string) => {
    r.links++;
    return label(txt);
  });
  t = t.replace(AUTOLINK, (_m, url: string) => {
    r.links++;
    return defang(url);
  });
  t = t.replace(HTMLISH, () => {
    r.html++;
    return "&lt;";
  });
  return t
    .replace(/\]\(/g, "] (")
    .replace(/\]\[/g, "] [")
    .replace(/\]:/g, "] :")
    .replace(/\]$/, "] ");
}

export function sanitizeForModel(input: string): {
  text: string;
  report: Report;
} {
  const report: Report = {
    invisibleRemoved: 0,
    hiddenTagText: false,
    images: 0,
    links: 0,
    html: 0,
  };
  return {
    text: neutralise(stripInvisible(input, report), report),
    report,
  };
}
