// The independent judge of the sanitiser (plan 04-02). A CommonMark parser, used here only: it never
// ships in the Worker (the sanitiser is bounded regular expressions, research Pitfall 1). A text
// passes when parsing it finds no node that a renderer could load or follow, and no character of the
// invisible union survives except the two emoji glue characters in the places an emoji needs them.
import { fromMarkdown } from "mdast-util-from-markdown";

// The node types that would load a resource, link to one, or let raw HTML through.
const LIVE_TYPES = new Set([
  "image",
  "imageReference",
  "link",
  "linkReference",
  "definition",
  "html",
]);

const INVISIBLE =
  /[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}\p{Co}\p{Cs}\p{Cn}]/u;
const PICTOGRAPHIC = /\p{Extended_Pictographic}/u;

interface MdNode {
  type: string;
  position?: { start?: { offset?: number } };
  children?: MdNode[];
}

export interface Finding {
  // A node type, or "invisible".
  type: string;
  // Offset in the text (UTF-16 units).
  offset: number;
  // For an invisible character, its code point.
  codePoint?: number;
}

function walk(node: MdNode, out: Finding[]): void {
  if (LIVE_TYPES.has(node.type)) {
    out.push({ type: node.type, offset: node.position?.start?.offset ?? -1 });
  }
  for (const child of node.children ?? []) {
    walk(child, out);
  }
}

// The offending invisible characters. Newline and tab are the two allowed controls. U+200D is
// allowed only between two pictographs, U+FE0F only after a pictograph or a keycap base.
function invisibleFindings(text: string): Finding[] {
  const found: Finding[] = [];
  const cps = Array.from(text);
  let offset = 0;
  for (let i = 0; i < cps.length; i++) {
    const ch = cps[i] as string;
    const cp = ch.codePointAt(0) as number;
    if (cp !== 0x0a && cp !== 0x09 && INVISIBLE.test(ch)) {
      const prev = cps[i - 1];
      const next = cps[i + 1];
      const joiner =
        cp === 0x200d &&
        prev !== undefined &&
        next !== undefined &&
        PICTOGRAPHIC.test(prev) &&
        PICTOGRAPHIC.test(next);
      const selector =
        cp === 0xfe0f &&
        prev !== undefined &&
        (PICTOGRAPHIC.test(prev) || /^[0-9#*]$/.test(prev));
      if (!joiner && !selector) {
        found.push({ type: "invisible", offset, codePoint: cp });
      }
    }
    offset += ch.length;
  }
  return found;
}

export function liveConstructs(text: string): Finding[] {
  const out: Finding[] = [];
  walk(fromMarkdown(text) as unknown as MdNode, out);
  return [...out, ...invisibleFindings(text)];
}

// Fails with the offending types and offsets, never with the whole text.
export function assertNoLiveConstructs(text: string, label = "text"): void {
  const found = liveConstructs(text);
  if (found.length > 0) {
    const list = found
      .slice(0, 8)
      .map((f) =>
        f.codePoint === undefined
          ? `${f.type}@${f.offset}`
          : `${f.type}@${f.offset}(U+${f.codePoint.toString(16).toUpperCase()})`,
      )
      .join(", ");
    throw new Error(
      `${label}: ${found.length} live construct(s) left: ${list} (length ${text.length})`,
    );
  }
}
