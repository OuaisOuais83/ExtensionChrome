// Plan 11-01: the one rule that names an assistant from facts the OAuth library verified (11-CONTEXT
// G1), the words each kind uses (G7), and the two grant schemas that carry the kind (G3). The kind
// is a label, never a permission: the look-alike table below is the proof that a client cannot
// make itself « chatgpt » by naming itself so (T-11-01).
import { describe, expect, it } from "vitest";
import {
  AccountPropsSchema,
  GrantMetadataSchema,
  grantMetadataFor,
} from "../src/auth/account.ts";
import {
  ASSISTANT_KINDS,
  type AssistantKind,
  assistantName,
  assistantOf,
  assistantWords,
} from "../src/oauth/assistant.ts";

// The kind is decided from the FULL redirect URI (quick fix 2026-12-03, phase-11 review F1): a
// host alone would give the trusted « Relier ChatGPT » heading to any https://chatgpt.com/... URI,
// a custom GPT Action callback registered through open DCR included. Exact strings for Claude and
// the fixed ChatGPT callback, one anchored pattern for the ChatGPT callback-id family; anything
// else on those hosts (query, fragment, trailing slash, other case, other path) is « other ».
const CASES: ReadonlyArray<readonly [string, boolean, AssistantKind]> = [
  ["https://claude.ai/api/mcp/auth_callback", false, "claude"],
  // W4: Anthropic may move the hosted callback to claude.com; only the exact URI counts.
  ["https://claude.com/api/mcp/auth_callback", false, "claude"],
  ["https://chatgpt.com/connector_platform_oauth_redirect", false, "chatgpt"],
  ["https://chatgpt.com/connector/oauth/test-callback-id", false, "chatgpt"],
  ["https://chatgpt.com/connector/oauth/AbC_09-z", false, "chatgpt"],
  ["https://chat.mistral.ai/oauth/callback", false, "lechat"],
  // Phase-11 review F2: only the exact host chat.mistral.ai, any https path (the real callback
  // path is an owner check, G29). Every other Mistral host is « other ».
  ["https://chat.mistral.ai/", false, "lechat"],
  ["https://chat.mistral.ai/any/other/path?x=1", false, "lechat"],
  ["https://Chat.Mistral.AI/oauth/callback", false, "lechat"],
  ["https://mistral.ai/oauth/callback", false, "other"],
  ["https://callback.mistral.ai/oauth/callback", false, "other"],
  ["https://console.mistral.ai/oauth/callback", false, "other"],
  ["https://api.chat.mistral.ai/oauth/callback", false, "other"],
  ["https://evil.chat.mistral.ai/oauth/callback", false, "other"],
  ["https://chat.mistral.ai.evil.example/oauth/callback", false, "other"],
  ["http://chat.mistral.ai/oauth/callback", false, "other"],
  ["https://chat.mistral.ai:8443/oauth/callback", false, "other"],
  ["https://chat.mistral.ai/oauth/callback#x", false, "other"],
  ["https://user@chat.mistral.ai/oauth/callback", false, "other"],
  ["http://localhost:6274/callback", true, "local"],
  ["http://127.0.0.1:4567/callback", true, "local"],
  ["http://[::1]:4567/callback", true, "local"],
  // Loopback decides first, whatever the URI says.
  ["https://claude.ai/api/mcp/auth_callback", true, "local"],
  // A custom GPT Action callback: on chatgpt.com, but anyone can register one (F1).
  ["https://chatgpt.com/aip/g-0123456789abcdef/oauth/callback", false, "other"],
  ["https://chatgpt.com/aip/g-abc/oauth/callback?x=1", false, "other"],
  ["https://chatgpt.com/", false, "other"],
  ["https://chatgpt.com", false, "other"],
  ["https://chatgpt.com/connector/oauth/", false, "other"],
  ["https://chatgpt.com/connector/oauth/abc/", false, "other"],
  ["https://chatgpt.com/connector/oauth/abc/def", false, "other"],
  ["https://chatgpt.com/connector/oauth/a.b", false, "other"],
  ["https://chatgpt.com/connector/oauth/a%2Fb", false, "other"],
  ["https://chatgpt.com/connector/oauth/abc?x=1", false, "other"],
  ["https://chatgpt.com/connector/oauth/abc#x", false, "other"],
  ["https://chatgpt.com/Connector/oauth/abc", false, "other"],
  ["https://chatgpt.com/connector_platform_oauth_redirect/", false, "other"],
  ["https://chatgpt.com/connector_platform_oauth_redirect?x=1", false, "other"],
  ["https://chatgpt.com/connector_platform_oauth_redirect#x", false, "other"],
  ["https://ChatGPT.com/connector_platform_oauth_redirect", false, "other"],
  ["https://chatgpt.com/CONNECTOR_PLATFORM_OAUTH_REDIRECT", false, "other"],
  ["http://chatgpt.com/connector_platform_oauth_redirect", false, "other"],
  ["https://chatgpt.com:443/connector_platform_oauth_redirect", false, "other"],
  ["https://claude.ai/api/mcp/auth_callback/", false, "other"],
  ["https://claude.ai/api/mcp/auth_callback?x=1", false, "other"],
  ["https://claude.ai/api/mcp/auth_callback#x", false, "other"],
  ["https://CLAUDE.AI/api/mcp/auth_callback", false, "other"],
  ["https://claude.ai/API/mcp/auth_callback", false, "other"],
  ["http://claude.ai/api/mcp/auth_callback", false, "other"],
  ["https://claude.ai:443/api/mcp/auth_callback", false, "other"],
  ["https://claude.ai/other/callback", false, "other"],
  ["https://claude.ai/", false, "other"],
  ["https://claude.ai.evil.example/api/mcp/auth_callback", false, "other"],
  ["https://claude.com.evil.example/api/mcp/auth_callback", false, "other"],
  ["https://www.claude.com/api/mcp/auth_callback", false, "other"],
  ["https://api.claude.ai/api/mcp/auth_callback", false, "other"],
  ["https://notclaude.ai/api/mcp/auth_callback", false, "other"],
  ["https://evilchatgpt.com/connector_platform_oauth_redirect", false, "other"],
  ["https://www.chatgpt.com/connector_platform_oauth_redirect", false, "other"],
  [
    "https://chatgpt.com.evil.example/connector_platform_oauth_redirect",
    false,
    "other",
  ],
  ["https://user@claude.ai/api/mcp/auth_callback", false, "other"],
  ["https://mistral.ai.example/oauth/callback", false, "other"],
  ["https://evil-mistral.ai/oauth/callback", false, "other"],
  ["https://evilmistral.ai/oauth/callback", false, "other"],
  ["com.example.app:/callback", false, "other"],
  ["claude.ai", false, "other"],
  ["", false, "other"],
  ["https://teams.microsoft.com/callback", false, "other"],
  ["https://gemini.google.com/callback", false, "other"],
];

describe("assistantOf", () => {
  for (const [redirectUri, redirectIsLoopback, expected] of CASES) {
    it(`${JSON.stringify(redirectUri)} (loopback ${redirectIsLoopback}) is ${expected}`, () => {
      expect(assistantOf({ redirectUri, redirectIsLoopback })).toBe(expected);
    });
  }

  it("ignores everything but the two facts: the declared name and the host field never reach the rule", () => {
    // The signature takes the redirect URI and the loopback flag only; a name would not type-check.
    const decided = assistantOf({
      redirectUri: "https://evil.example/callback",
      redirectIsLoopback: false,
      // @ts-expect-error a client name is not an input of the rule
      clientName: "ChatGPT",
    });
    expect(decided).toBe("other");
    // A host that says chatgpt.com does not decide either: only the full URI does.
    const byHost = assistantOf({
      redirectUri: "https://chatgpt.com/aip/g-abc/oauth/callback",
      redirectIsLoopback: false,
      // @ts-expect-error the host alone is not an input of the rule
      redirectHost: "chatgpt.com",
    });
    expect(byHost).toBe("other");
  });

  it("lists exactly the five kinds of the decision", () => {
    expect([...ASSISTANT_KINDS]).toEqual([
      "claude",
      "chatgpt",
      "lechat",
      "local",
      "other",
    ]);
  });
});

describe("assistantName", () => {
  it("names Claude, ChatGPT and Le Chat, and nothing for another assistant", () => {
    expect(assistantName("claude")).toBe("Claude");
    expect(assistantName("local")).toBe("Claude");
    expect(assistantName("chatgpt")).toBe("ChatGPT");
    expect(assistantName("lechat")).toBe("Le Chat");
    expect(assistantName("other")).toBeNull();
  });
});

describe("assistantWords", () => {
  const CLAUDE = {
    demonstrative: "ce Claude",
    inside: "dans Claude",
    toward: "à Claude",
    from: "depuis Claude",
    forReading: "pour Claude",
  };
  const NEUTRAL = {
    demonstrative: "cet assistant",
    inside: "dans votre assistant",
    toward: "à votre assistant",
    from: "depuis votre assistant",
    forReading: "pour votre assistant",
  };

  it("gives the Claude words to claude, local and legacy", () => {
    for (const kind of ["claude", "local", "legacy"] as const) {
      expect(assistantWords(kind), kind).toEqual(CLAUDE);
    }
  });

  it("gives the neutral words to chatgpt, lechat and other", () => {
    for (const kind of ["chatgpt", "lechat", "other"] as const) {
      expect(assistantWords(kind), kind).toEqual(NEUTRAL);
    }
  });

  it("returns frozen objects", () => {
    for (const kind of [...ASSISTANT_KINDS, "legacy"] as const) {
      expect(Object.isFrozen(assistantWords(kind)), kind).toBe(true);
    }
  });
});

describe("the grant schemas carry the kind and keep every grant written before phase 11", () => {
  const props = {
    userId: "AbCdEfGhIjKlMnOp",
    authorizedAt: "2026-12-03T10:00:00.000Z",
  };

  it("AccountPropsSchema accepts the pre-phase shape and the optional assistant", () => {
    expect(AccountPropsSchema.safeParse(props).success).toBe(true);
    for (const assistant of ASSISTANT_KINDS) {
      const parsed = AccountPropsSchema.safeParse({ ...props, assistant });
      expect(parsed.success, assistant).toBe(true);
      expect(parsed.data?.assistant).toBe(assistant);
    }
    expect(AccountPropsSchema.parse(props)).toEqual(props);
  });

  it("AccountPropsSchema refuses an unknown assistant, legacy as a stored value and any other key", () => {
    expect(
      AccountPropsSchema.safeParse({ ...props, assistant: "gemini" }).success,
    ).toBe(false);
    expect(
      AccountPropsSchema.safeParse({ ...props, assistant: "legacy" }).success,
    ).toBe(false);
    expect(
      AccountPropsSchema.safeParse({ ...props, assistant: "ChatGPT" }).success,
    ).toBe(false);
    expect(
      AccountPropsSchema.safeParse({ ...props, assistant: 1 }).success,
    ).toBe(false);
    expect(
      AccountPropsSchema.safeParse({ ...props, email: "a@b.invalid" }).success,
    ).toBe(false);
    expect(
      AccountPropsSchema.safeParse({ ...props, host: "chatgpt.com" }).success,
    ).toBe(false);
  });

  it("GrantMetadataSchema accepts the v1 object with and without assistant", () => {
    const metadata = { v: 1, client: "Client Example", surface: "hosted" };
    expect(GrantMetadataSchema.safeParse(metadata).success).toBe(true);
    expect(
      GrantMetadataSchema.safeParse({ ...metadata, domain: "client.example" })
        .success,
    ).toBe(true);
    for (const assistant of ASSISTANT_KINDS) {
      expect(
        GrantMetadataSchema.safeParse({ ...metadata, assistant }).success,
        assistant,
      ).toBe(true);
    }
    expect(
      GrantMetadataSchema.safeParse({ ...metadata, assistant: "gemini" })
        .success,
    ).toBe(false);
    expect(
      GrantMetadataSchema.safeParse({ ...metadata, other: "x" }).success,
    ).toBe(false);
  });

  it("grantMetadataFor without the kind keeps the pre-phase shape; with the kind (11-02) it adds exactly that key", () => {
    const written = grantMetadataFor({
      clientId: "c",
      clientName: "Client Example",
      redirectUri: "https://chatgpt.com/connector_platform_oauth_redirect",
      redirectHost: "chatgpt.com",
      redirectIsLoopback: false,
      scope: ["mcp:tools"],
    });
    expect(written).toEqual({
      v: 1,
      client: "Client Example",
      surface: "hosted",
    });
    expect("assistant" in written).toBe(false);
    expect(
      grantMetadataFor(
        {
          clientId: "c",
          clientName: "Client Example",
          redirectUri: "https://chatgpt.com/connector_platform_oauth_redirect",
          redirectHost: "chatgpt.com",
          redirectIsLoopback: false,
          scope: ["mcp:tools"],
        },
        "chatgpt",
      ),
    ).toEqual({
      v: 1,
      client: "Client Example",
      surface: "hosted",
      assistant: "chatgpt",
    });
  });
});
