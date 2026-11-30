// Contact resolution (plan 03-04, CONT-03). One resolver serves find_contacts and send_message,
// so "who matches" is decided in one place, on the server, among the caller's confirmed contacts
// only. The model never receives the address book: at most 5 candidates, none above that.
//
// Display names are written by other people. A name reaches Claude only through safeLabel (a
// charset filter at the output, research Pitfall 5 and decision Q4); otherwise the candidate is
// shown by identifier and verified e-mail alone.

export const MAX_CANDIDATES = 5;
export const MIN_QUERY_LENGTH = 2;

const CONTACT_ID = /^ct_[A-Za-z0-9_-]{22}$/;
// Letters, combining marks, apostrophes (straight and typographic), space, dot, hyphen.
const SAFE_LABEL = /^[\p{L}\p{M}'’ .-]{2,80}$/u;
const HAS_LETTER = /\p{L}/u;

export interface ContactCandidate {
  contactId: string;
  userId: string;
  email: string;
  // Already passed through safeLabel: absent when the display name is not a safe human name.
  name?: string;
}

// For comparison only, never stored or displayed: NFKD, marks removed, lower case, single spaces.
export function normaliseName(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

// The display name when it is a short human name, else undefined. Digits, punctuation other than
// the few above, markup, control and format characters and line breaks all refuse the name.
export function safeLabel(name: string | null | undefined): string | undefined {
  if (typeof name !== "string" || !SAFE_LABEL.test(name)) {
    return undefined;
  }
  const trimmed = name.trim();
  if (trimmed.length < 2 || !HAS_LETTER.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

// One line of a candidate list, shared by both tools: « ct_… | Nom | e-mail », the name segment
// omitted when it did not pass safeLabel.
export function candidateLine(candidate: ContactCandidate): string {
  return candidate.name
    ? `${candidate.contactId} | ${candidate.name} | ${candidate.email}`
    : `${candidate.contactId} | ${candidate.email}`;
}

interface Row {
  contact_id: string;
  user_id: string;
  email: string;
  name: string | null;
}

interface Entry {
  candidate: ContactCandidate;
  normalisedName: string;
  nameWords: string[];
  lowerEmail: string;
}

function words(normalised: string): string[] {
  return normalised.split(/[\s'’-]+/).filter(Boolean);
}

function toEntry(row: Row): Entry {
  const label = safeLabel(row.name);
  const normalisedName = normaliseName(row.name ?? "");
  return {
    candidate: {
      contactId: row.contact_id,
      userId: row.user_id,
      email: row.email,
      ...(label === undefined ? {} : { name: label }),
    },
    normalisedName,
    nameWords: words(normalisedName),
    lowerEmail: row.email.toLowerCase(),
  };
}

function byNameThenEmail(a: Entry, b: Entry): number {
  if (a.normalisedName !== b.normalisedName) {
    return a.normalisedName < b.normalisedName ? -1 : 1;
  }
  if (a.lowerEmail !== b.lowerEmail) {
    return a.lowerEmail < b.lowerEmail ? -1 : 1;
  }
  return 0;
}

// The caller's active contacts matching the query, by the first tier that finds anyone: exact
// contact id, exact e-mail (any case), exact normalised name, word prefix (every query word
// prefixes a word of the name). More than 5 matches in that tier: no candidate and moreMatches.
export async function resolveContacts(
  db: D1Database,
  ownerId: string,
  query: string,
): Promise<{ candidates: ContactCandidate[]; moreMatches: boolean }> {
  const text = query.trim();
  if ([...text].length < MIN_QUERY_LENGTH) {
    return { candidates: [], moreMatches: false };
  }

  // The only read: the owner and the status are filtered here, so no other row ever leaves D1.
  const rows = await db
    .prepare(
      `SELECT c."id" AS contact_id, u."id" AS user_id, u."email" AS email, u."name" AS name
         FROM contact c JOIN "user" u ON u."id" = c.contact_user_id
        WHERE c.owner_id = ?1 AND c.status = 'active'`,
    )
    .bind(ownerId)
    .all<Row>();
  const entries = rows.results.map(toEntry);

  const normalisedQuery = normaliseName(text);
  const queryWords = words(normalisedQuery);
  const tiers: (() => Entry[])[] = [
    () =>
      CONTACT_ID.test(text)
        ? entries.filter((entry) => entry.candidate.contactId === text)
        : [],
    () =>
      text.includes("@")
        ? entries.filter((entry) => entry.lowerEmail === text.toLowerCase())
        : [],
    () =>
      normalisedQuery === ""
        ? []
        : entries.filter((entry) => entry.normalisedName === normalisedQuery),
    () =>
      queryWords.length === 0
        ? []
        : entries.filter((entry) =>
            queryWords.every((queryWord) =>
              entry.nameWords.some((word) => word.startsWith(queryWord)),
            ),
          ),
  ];

  for (const tier of tiers) {
    const matches = tier();
    if (matches.length === 0) {
      continue;
    }
    if (matches.length > MAX_CANDIDATES) {
      return { candidates: [], moreMatches: true };
    }
    return {
      candidates: matches.sort(byNameThenEmail).map((entry) => entry.candidate),
      moreMatches: false,
    };
  }
  return { candidates: [], moreMatches: false };
}
