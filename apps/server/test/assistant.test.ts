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

const CASES: ReadonlyArray<readonly [string, boolean, AssistantKind]> = [
  ["claude.ai", false, "claude"],
  // W4: Anthropic may move the hosted callback to claude.com; only the exact host counts.
  ["claude.com", false, "claude"],
  ["chatgpt.com", false, "chatgpt"],
  ["chat.mistral.ai", false, "lechat"],
  ["callback.mistral.ai", false, "lechat"],
  ["mistral.ai", false, "lechat"],
  ["localhost", true, "local"],
  ["127.0.0.1", true, "local"],
  ["::1", true, "local"],
  // Loopback decides first, whatever the host says.
  ["claude.ai", true, "local"],
  ["claude.ai.evil.example", false, "other"],
  ["claude.com.evil.example", false, "other"],
  ["www.claude.com", false, "other"],
  ["api.claude.ai", false, "other"],
  ["notclaude.ai", false, "other"],
  ["notclaude.com", false, "other"],
  ["evilchatgpt.com", false, "other"],
  ["www.chatgpt.com", false, "other"],
  ["chatgpt.com.evil.example", false, "other"],
  ["mistral.ai.example", false, "other"],
  ["evil-mistral.ai", false, "other"],
  ["evilmistral.ai", false, "other"],
  ["", false, "other"],
  ["teams.microsoft.com", false, "other"],
  ["gemini.google.com", false, "other"],
];

describe("assistantOf", () => {
  for (const [redirectHost, redirectIsLoopback, expected] of CASES) {
    it(`${JSON.stringify(redirectHost)} (loopback ${redirectIsLoopback}) is ${expected}`, () => {
      expect(assistantOf({ redirectHost, redirectIsLoopback })).toBe(expected);
    });
  }

  it("reads the host a URL parser gives, upper case included", () => {
    for (const [uri, expected] of [
      ["https://CLAUDE.AI/api/mcp/auth_callback", "claude"],
      ["https://ChatGPT.com/connector_platform_oauth_redirect", "chatgpt"],
      ["https://Chat.Mistral.AI/oauth/callback", "lechat"],
      ["https://claude.ai.evil.example/api/mcp/auth_callback", "other"],
    ] as const) {
      const url = new URL(uri);
      expect(
        assistantOf({ redirectHost: url.hostname, redirectIsLoopback: false }),
      ).toBe(expected);
    }
  });

  it("ignores everything but the two facts: the declared name never reaches the rule", () => {
    // The signature takes the host and the loopback flag only; a name would not type-check.
    const decided = assistantOf({
      redirectHost: "evil.example",
      redirectIsLoopback: false,
      // @ts-expect-error a client name is not an input of the rule
      clientName: "ChatGPT",
    });
    expect(decided).toBe("other");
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
