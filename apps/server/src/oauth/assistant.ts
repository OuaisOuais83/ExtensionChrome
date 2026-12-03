// The assistant a grant was given to, named from facts the OAuth library verified (phase 11,
// 11-CONTEXT G1 and G2). It is a label, never a permission: no policy code may import this module
// (the egress gate, the taint, the caps and the hold policies are blind to the assistant kind, F4),
// it is read only by the consent page, the connected-assistants page, the model-facing words of G7
// and the closed log enum.
//
// The kind comes from the FULL redirect URI and nothing else (quick fix 2026-12-03, phase-11
// review F1). The authorization code only reaches that URI, so a client that lies about it gets no
// token; the client name and the client id are declared by the client and never decide anything
// (T-11-01). A host alone is not enough: anyone can register a custom GPT Action callback
// (https://chatgpt.com/aip/g-<id>/oauth/callback) through open DCR, and the code would land in a
// GPT its author controls. So Claude and the fixed ChatGPT callback are exact strings, the ChatGPT
// callback-id family is one anchored pattern, and any variant (query, fragment, trailing slash,
// other case, explicit port, other path) is « other ». « claude.ai.evil.example »,
// « evilchatgpt.com », « mistral.ai.example » and « console.mistral.ai » are « other ».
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

const CLAUDE_CALLBACKS: ReadonlySet<string> = new Set([
  "https://claude.ai/api/mcp/auth_callback",
  // claude.com: Anthropic may move the hosted callback there; only the exact URI counts.
  "https://claude.com/api/mcp/auth_callback",
]);

const CHATGPT_CALLBACK =
  "https://chatgpt.com/connector_platform_oauth_redirect";
// The callback-id family of ChatGPT connectors: one path segment of the id alphabet, nothing after.
const CHATGPT_CALLBACK_ID =
  /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]+$/;

// Le Chat: only the exact host chat.mistral.ai (phase-11 review F2: a *.mistral.ai suffix would
// name Le Chat for any Mistral subdomain). The real callback path is not documented (owner check
// G29), so any path on that host counts, on a plain https URI (no credentials, no explicit port,
// no fragment).
const LECHAT_HOST = "chat.mistral.ai";

function isLeChat(redirectUri: string): boolean {
  let url: URL;
  try {
    url = new URL(redirectUri);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    url.hostname === LECHAT_HOST &&
    url.username === "" &&
    url.password === "" &&
    url.port === "" &&
    url.hash === "" &&
    !redirectUri.includes("#")
  );
}

// Loopback decides first: the library flags it from the redirect URI, and a local application is
// not a hosted assistant whatever it says.
export function assistantOf(input: {
  redirectUri: string;
  redirectIsLoopback: boolean;
}): AssistantKind {
  if (input.redirectIsLoopback) {
    return "local";
  }
  const uri = input.redirectUri;
  if (CLAUDE_CALLBACKS.has(uri)) {
    return "claude";
  }
  if (uri === CHATGPT_CALLBACK || CHATGPT_CALLBACK_ID.test(uri)) {
    return "chatgpt";
  }
  if (isLeChat(uri)) {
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
