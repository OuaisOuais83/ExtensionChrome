// The assistant a grant was given to, named from facts the OAuth library verified (phase 11,
// 11-CONTEXT G1 and G2). It is a label, never a permission: no policy code may import this module
// (the egress gate, the taint, the caps and the hold policies are blind to the assistant kind, F4),
// it is read only by the consent page, the connected-assistants page, the model-facing words of G7
// and the closed log enum.
//
// The kind comes from the redirect host and nothing else. The authorization code only reaches that
// host, so a client that lies about it gets no token; the client name and the client id are
// declared by the client and never decide anything (T-11-01). The comparisons are exact (or a
// dot-suffix for Mistral): « claude.ai.evil.example », « evilchatgpt.com » and « mistral.ai.example »
// are « other ».
//
// Erasable TypeScript only (no enum keyword, namespace or parameter property).

export const ASSISTANT_KINDS = [
  "claude",
  "chatgpt",
  "lechat",
  "local",
  "other",
] as const;

export type AssistantKind = (typeof ASSISTANT_KINDS)[number];

// « legacy » is never stored: it reads a grant written before phase 11, which keeps today's words.
export type AssistantWordsKind = AssistantKind | "legacy";

export interface AssistantWords {
  // « ce Claude » / « cet assistant »
  readonly demonstrative: string;
  // « dans Claude » / « dans votre assistant »
  readonly inside: string;
  // « à Claude » / « à votre assistant »
  readonly toward: string;
  // « depuis Claude » / « depuis votre assistant »
  readonly from: string;
  // « pour Claude » / « pour votre assistant »
  readonly forReading: string;
}

const MISTRAL_HOST = "mistral.ai";

// Expects the hostname a URL parser gives (lower case). Loopback decides first: the library flags it
// from the redirect URI, and a local application is not a hosted assistant whatever it says.
export function assistantOf(input: {
  redirectHost: string;
  redirectIsLoopback: boolean;
}): AssistantKind {
  if (input.redirectIsLoopback) {
    return "local";
  }
  const host = input.redirectHost;
  // claude.com: Anthropic may move the hosted callback there; only the exact host counts.
  if (host === "claude.ai" || host === "claude.com") {
    return "claude";
  }
  if (host === "chatgpt.com") {
    return "chatgpt";
  }
  if (host === MISTRAL_HOST || host.endsWith(`.${MISTRAL_HOST}`)) {
    return "lechat";
  }
  return "other";
}

// The name an interface may give the assistant. Claude Code is the supported local client; the
// connected-assistants row says more about it (UI-SPEC D172). Another assistant has no name.
export function assistantName(kind: AssistantKind): string | null {
  switch (kind) {
    case "claude":
    case "local":
      return "Claude";
    case "chatgpt":
      return "ChatGPT";
    case "lechat":
      return "Le Chat";
    case "other":
      return null;
  }
}

const CLAUDE_WORDS: AssistantWords = Object.freeze({
  demonstrative: "ce Claude",
  inside: "dans Claude",
  toward: "à Claude",
  from: "depuis Claude",
  forReading: "pour Claude",
});

// One neutral set for ChatGPT, Le Chat and any other assistant: « ce ChatGPT » reads badly in
// French and would multiply the variants (G7).
const NEUTRAL_WORDS: AssistantWords = Object.freeze({
  demonstrative: "cet assistant",
  inside: "dans votre assistant",
  toward: "à votre assistant",
  from: "depuis votre assistant",
  forReading: "pour votre assistant",
});

export function assistantWords(kind: AssistantWordsKind): AssistantWords {
  switch (kind) {
    case "claude":
    case "local":
    case "legacy":
      return CLAUDE_WORDS;
    case "chatgpt":
    case "lechat":
    case "other":
      return NEUTRAL_WORDS;
  }
}
