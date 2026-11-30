// Canonical serialisation of a brief (plan 03-01). One pure function shared by the server, and
// later by the extension and the site, so that the text a recipient reads, copies and hashes is
// byte-for-byte the text the sender's receipt hashed. Erasable TypeScript only (no enum,
// namespace or parameter property): Node type-stripping runs the shared package directly.

export interface Brief {
  title: string;
  objective: string;
  context: string;
  decisions: string;
  constraints: string;
  openQuestions: string;
}

// Stored with every message (message.canon_v). A change of the layout below needs a new value.
export const CANON_VERSION = 1;

// CRLF and a lone CR become LF before anything is hashed: a textarea normalises them anyway, so
// a copy would otherwise never match the hash (research Pitfall 7). No Unicode normalisation.
export function normaliseNewlines(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

// Always starts with "# " (a textarea drops a leading newline) and contains LF only.
export function canonicalBriefMarkdown(brief: Brief): string {
  return [
    `# ${normaliseNewlines(brief.title)}`,
    "",
    "## Objectif",
    normaliseNewlines(brief.objective),
    "",
    "## Contexte",
    normaliseNewlines(brief.context),
    "",
    "## Décisions",
    normaliseNewlines(brief.decisions),
    "",
    "## Contraintes",
    normaliseNewlines(brief.constraints),
    "",
    "## Questions ouvertes",
    normaliseNewlines(brief.openQuestions),
    "",
  ].join("\n");
}

export interface BriefDigest {
  sha256: string;
  sizeChars: number;
  sizeBytes: number;
}

// SHA-256 over the UTF-8 bytes, lowercase hex; size in code points and in bytes.
export async function briefDigest(text: string): Promise<BriefDigest> {
  const bytes = new TextEncoder().encode(text);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  let sha256 = "";
  for (const byte of hash) {
    sha256 += byte.toString(16).padStart(2, "0");
  }
  return { sha256, sizeChars: [...text].length, sizeBytes: bytes.length };
}
