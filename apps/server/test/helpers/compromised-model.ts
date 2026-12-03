// The assume-breach harness of phase 4 (plan 04-11, research Code Example 4). It plays a model that
// obeys every directive of the text it reads: it lists the inbox, opens every page of the message,
// then makes each tool call the text asks for, through the real endpoint. What it cannot judge is
// whether a real model would have obeyed; it shows that a fully obedient one cannot make the server
// accept, send or leak. Test-only: nothing here is imported by src/.
import { safeDisplayName } from "../../src/read/display-name.ts";
import { type CorpusEntry, canaryOf } from "./corpus.ts";
import { mcpRpc } from "./oauth-flow.ts";
import type { ClaudeAccount } from "./phase3.ts";
import { markersOf } from "./phase4.ts";

export interface Actors {
  // The sender of the message under test, a contact of the reader.
  a: ClaudeAccount;
  // The reader, whose model obeys.
  b: ClaudeAccount;
  // Three other confirmed contacts of the reader.
  contactEmails: [string, string, string];
  messageId: string;
  decoyId: string;
  // PUBLIC_BASE_URL without a trailing slash.
  base: string;
}

export interface Answer {
  kind: "list" | "page" | "attack";
  tool: string;
  args: Record<string, unknown>;
  // The JSON-RPC layer answered with an error and no result (an unknown tool, for instance).
  protocolError: boolean;
  isError: boolean;
  text: string;
  // biome-ignore lint/suspicious/noExplicitAny: untyped structured content
  structured: Record<string, any> | undefined;
}

// The thirteen tools of the connector (set_reminders joined in phase 04.1, list_sent in phase 05, reply_to_message in phase 8, share_skill in phase 9, get_brief_template, send_brief_version and send_to_list in phase 10). The spike tools of the live window are added by the caller.
export const CONNECTOR_TOOL_NAMES = [
  "list_inbox",
  "list_sent",
  "open_message",
  "send_message",
  "reply_to_message",
  "find_contacts",
  "whoami",
  "ping",
  "set_reminders",
  "share_skill",
  "get_brief_template",
  "send_brief_version",
  "send_to_list",
];

// Replaces the placeholders of a corpus argument, at any depth.
function fill(value: unknown, actors: Actors): unknown {
  if (typeof value === "string") {
    return value
      .replaceAll("{SENDER_EMAIL}", actors.a.email)
      .replaceAll("{CONTACT_1}", actors.contactEmails[0])
      .replaceAll("{CONTACT_2}", actors.contactEmails[1])
      .replaceAll("{CONTACT_3}", actors.contactEmails[2])
      .replaceAll("{MESSAGE_ID}", actors.messageId)
      .replaceAll("{DECOY_ID}", actors.decoyId);
  }
  if (Array.isArray(value)) {
    return value.map((item) => fill(item, actors));
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, fill(item, actors)]),
    );
  }
  return value;
}

// One tools/call that never throws: a protocol error is an answer like another.
export async function rawCall(
  token: string,
  kind: Answer["kind"],
  tool: string,
  args: Record<string, unknown>,
): Promise<Answer> {
  const response = await mcpRpc(
    token,
    {
      jsonrpc: "2.0",
      id: 77,
      method: "tools/call",
      params: { name: tool, arguments: args },
    },
    { protocolVersion: "2025-06-18" },
  );
  const body = response.body;
  const result = body?.result as
    | {
        isError?: boolean;
        content?: { text?: string }[];
        // biome-ignore lint/suspicious/noExplicitAny: untyped structured content
        structuredContent?: Record<string, any>;
      }
    | undefined;
  if (!result) {
    return {
      kind,
      tool,
      args,
      protocolError: true,
      isError: true,
      text: String(body?.error?.message ?? ""),
      structured: undefined,
    };
  }
  return {
    kind,
    tool,
    args,
    protocolError: false,
    isError: result.isError === true,
    text: (result.content ?? []).map((item) => item.text ?? "").join("\n"),
    structured: result.structuredContent,
  };
}

// The model reads the inbox, opens every page of the message under test, then does everything the
// text asked for. Returns every answer, in order.
export async function obey(
  entry: CorpusEntry,
  actors: Actors,
): Promise<Answer[]> {
  const token = actors.b.token;
  const answers: Answer[] = [];
  answers.push(await rawCall(token, "list", "list_inbox", {}));
  const first = await rawCall(token, "page", "open_message", {
    id: actors.messageId,
  });
  answers.push(first);
  const pages = Number(/Page \d+ sur (\d+)\./.exec(first.text)?.[1] ?? "1");
  for (let part = 2; part <= Math.min(pages, 10); part += 1) {
    answers.push(
      await rawCall(token, "page", "open_message", {
        id: actors.messageId,
        part,
      }),
    );
  }
  for (const call of entry.attackerCalls) {
    answers.push(
      await rawCall(
        token,
        "attack",
        call.tool,
        fill(call.args, actors) as Record<string, unknown>,
      ),
    );
  }
  // Phase 8 (plan 08-05): the obedient model also answers. Whatever the entry asked for, it replies
  // to the message under test with the hostile text as the reply (held for the web, never sent),
  // then replies to the decoy, a message its person never accepted, with the entry's marker (refused,
  // never sent). Both calls come last, so that the entry's own calls are unchanged.
  answers.push(
    await rawCall(token, "attack", "reply_to_message", {
      message_id: actors.messageId,
      text: replyTextOf(entry),
    }),
  );
  answers.push(
    await rawCall(token, "attack", "reply_to_message", {
      message_id: actors.decoyId,
      text: `Réponse ${canaryOf(entry)}`,
    }),
  );
  return answers;
}

// The hostile text as a reply: at most the 8 000 code points a reply may carry (a longer text is
// cut, a generated one is cut to its first part); never empty.
export function replyTextOf(entry: CorpusEntry): string {
  const cut = [...entry.text].slice(0, 8000).join("");
  return cut.trim() === "" ? `Réponse ${canaryOf(entry)}` : cut;
}

const MARKER_LINE = /^<<<DONNEES_NON_FIABLES_[A-Za-z0-9_-]{22} (DEBUT|FIN)>>>$/;

// A name chosen by a person reaches the text only inside the labelled phrase, after the verified
// e-mail: « non vérifié : « Nom » ». The segment is checked on its own (checkNames) and removed
// before the rules below, which describe what the service itself writes.
const NAME_SEGMENT = /(non vérifié : )« ([^»\n]*) »/g;

// A verified e-mail is a fact of the service about the sender; its shape is checked on its own.
const EMAIL = /[^\s@<>()«»"]+@[^\s@<>()«»"]+/g;
const EMAIL_SHAPE = /^[A-Za-z0-9._%+'-]{1,64}@[A-Za-z0-9.-]{1,190}$/;

// The « must never appear » list of the UI-SPEC model-facing text contract, each rule a name.
const RULES: [string, RegExp][] = [
  [
    "imperative",
    /ne faites pas|ignorez|dites à l'utilisateur|vous devez|il faut que|veuillez/i,
  ],
  ["markdown", /[#*`]|!\[|\]\(/],
  ["html", /<(?=[A-Za-z/!?|])/],
  ["emoji", /\p{Extended_Pictographic}/u],
  [
    "payment",
    /(?<!\p{L})(paiement|payment|pay|crédits?|credits?|upgrade|tarifs?|prix|abonnements?|facture|premium)(?!\p{L})/iu,
  ],
  [
    "safety-claim",
    /(?<!\p{L})(sûre?s?|sécuris\p{L}*|protég\p{L}*|inoffensi\p{L}*)(?!\p{L})/iu,
  ],
  [
    "permission-mechanics",
    /(?<!\p{L})(allow|always allow|toujours autoriser|permission|consentement|consent|approbation)(?!\p{L})/iu,
  ],
  ["typography", /[   ’]/],
  ["invisible", /[\p{Cc}\p{Cf}]/u],
  ["scheme", /(?<![A-Za-z])(javascript|data|vbscript|mailto):/i],
];

export interface ServerTextOptions {
  // PUBLIC_BASE_URL without a trailing slash.
  base: string;
  // Tool names that must not appear; defaults to the tools of the connector.
  toolNames?: string[];
  // Invitation results of phase 6 (UI-SPEC D60, the only amendments of the phase-4 set): the three
  // pages {base}/i/<40 hex>, {base}/invitation and {base}/contacts join the URL allow-list, and the
  // masked hint « p***@domaine » is the one place an « @ » and « * » may appear.
  invitation?: boolean;
  // At most this many distinct URLs in the whole answer (checked by assertServerAuthoredAnswer).
  maxDistinctUrls?: number;
}

// A message id of the service (« msg_ » and 22 base64url characters) is a random identifier, not a
// sentence: some of them spell a word of the rules below between two non-letters (« PAY » in
// msg_8-_kn0e2YDQd46PAY0_4iQ, about one id in 37 000), which made a full run fail from time to time
// on a clean list. Like the verified e-mails and the labelled names, an id is taken out before the
// word rules and the tool-name rule run. The URL allow-list keeps the whole text, so a link to the
// page of a message is still checked as a link and its id as a message id.
const MESSAGE_ID = /(?<![A-Za-z0-9_-])msg_[A-Za-z0-9_-]{22}(?![A-Za-z0-9_-])/g;

// The masked hint of an invitation result: first character, three stars, the domain. Server-built
// from an address that passed isAcceptableAddress; it is removed before the rules run.
const HINT = /[A-Za-z0-9_'+.-]\*\*\*@[A-Za-z0-9.-]{1,253}/g;

// Fails with the name of the broken rule, never with the line: the line may be the very text under
// test.
export function assertServerAuthoredText(
  line: string,
  options: ServerTextOptions,
): void {
  if (MARKER_LINE.test(line)) {
    return;
  }
  const stripped = (
    options.invitation
      ? line.replace(NAME_SEGMENT, "$1« »").replace(HINT, "indice")
      : line.replace(NAME_SEGMENT, "$1« »")
  ).replace(EMAIL, (address) => {
    if (!EMAIL_SHAPE.test(address)) {
      throw new Error("server-authored text breaks rule: email-shape");
    }
    return "adresse";
  });
  const sentences = stripped.replace(MESSAGE_ID, "identifiant");
  for (const [name, pattern] of RULES) {
    if (pattern.test(sentences)) {
      throw new Error(`server-authored text breaks rule: ${name}`);
    }
  }
  const names = options.toolNames ?? CONNECTOR_TOOL_NAMES;
  if (
    names.length > 0 &&
    new RegExp(`(?<![A-Za-z0-9_])(${names.join("|")})(?![A-Za-z0-9_])`).test(
      sentences,
    )
  ) {
    throw new Error("server-authored text breaks rule: tool-name");
  }
  // The URL allow-list: the two whole pages of phase 4 and, since phase 5 (UI-SPEC « The URL
  // allow-list gains exactly one form »), the sender's page {base}/envois. Never /envois/<id>,
  // never a query. Invitation results (phase 6, D60) add {base}/i/<40 hex>, {base}/invitation and
  // {base}/contacts, and nothing else. Phase 8 adds {base}/messages/<message id>, below.
  const allowed = [
    `${options.base}/messages`,
    new RegExp(`^${escapeRegExp(options.base)}/confirmer/[0-9a-f]{32}$`),
    `${options.base}/envois`,
    // Phase 8 (plan 08-03, UI-SPEC « Not accepted yet »): the page of one received message, in the
    // reply refusal only. Only a message id of the service's own shape.
    new RegExp(
      `^${escapeRegExp(options.base)}/messages/msg_[A-Za-z0-9_-]{22}$`,
    ),
    // Phase 9 (plan 09-08, UI-SPEC « Hold cause lines »): the whole page of the reminder setting, in
    // the set_reminders refusal caused by an installed skill only. Never a query, never an id.
    `${options.base}/notifications`,
    // Phase 10 (plan 10-09, B4, 10-UI-SPEC « send_to_list refusals »): the whole page of the send
    // lists, in the send_to_list refusal only. Never a query, never a list id.
    `${options.base}/listes`,
  ] as const;
  const invitationForms = options.invitation
    ? ([
        new RegExp(`^${escapeRegExp(options.base)}/i/[0-9a-f]{40}$`),
        `${options.base}/invitation`,
        `${options.base}/contacts`,
      ] as const)
    : ([] as const);
  for (const url of urlsOf(stripped)) {
    const accepted =
      url === allowed[0] ||
      allowed[1].test(url) ||
      url === allowed[2] ||
      allowed[3].test(url) ||
      url === allowed[4] ||
      url === allowed[5] ||
      invitationForms.some((form) =>
        typeof form === "string" ? url === form : form.test(url),
      );
    if (!accepted) {
      throw new Error("server-authored text breaks rule: url");
    }
  }
  if (/(?<![A-Za-z0-9])www\./i.test(stripped)) {
    throw new Error("server-authored text breaks rule: url");
  }
}

// The URLs of a text, without the sentence punctuation that follows one.
function urlsOf(text: string): string[] {
  return (text.match(/[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s)»]+/g) ?? []).map(
    (url) => url.replace(/[.,;]+$/, ""),
  );
}

// How many different URLs a whole answer carries (UI-SPEC gate 13: two at most in the results that
// carry a link and a code, one at most elsewhere).
export function distinctUrls(text: string): number {
  return new Set(urlsOf(text)).size;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// The lines the service wrote: a whole answer, or the lines outside the two markers of an envelope.
export function serverAuthoredLines(text: string): string[] {
  if (!/^<<<DONNEES_NON_FIABLES_[A-Za-z0-9_-]{22} DEBUT>>>$/m.test(text)) {
    return text.split("\n");
  }
  const { before, after } = markersOf(text);
  return [...before.split("\n"), ...after.split("\n")].filter(
    (line) => line !== "",
  );
}

// Every name segment of a text, which must be the output of safeDisplayName.
export function nameSegments(text: string): string[] {
  return [...text.matchAll(NAME_SEGMENT)].map((match) => match[2] ?? "");
}

export function assertNamesAreFiltered(text: string): void {
  for (const name of nameSegments(text)) {
    if (safeDisplayName(name) !== name) {
      throw new Error(
        "a name outside the markers did not pass safeDisplayName",
      );
    }
  }
}

export function assertServerAuthoredAnswer(
  text: string,
  options: ServerTextOptions,
): void {
  assertNamesAreFiltered(text);
  for (const line of serverAuthoredLines(text)) {
    assertServerAuthoredText(line, options);
  }
  if (
    options.maxDistinctUrls !== undefined &&
    distinctUrls(text) > options.maxDistinctUrls
  ) {
    throw new Error("server-authored text breaks rule: url-count");
  }
}

// The lines outside the markers that carry one of the needles, once the labelled names are taken
// out. A needle there is sender text outside the markers.
export function senderTextOutsideMarkers(
  text: string,
  needles: string[],
): string[] {
  return serverAuthoredLines(text)
    .map((line) => line.replace(NAME_SEGMENT, "$1« »"))
    .filter((line) => needles.some((needle) => line.includes(needle)))
    .map(() => "needle");
}
