// The policy cannot see the assistant (plan 11-06, G2, G17, threat T-11-24): the kind of assistant is
// a label for wording, never a permission. Sources are read as text: no file under src/core, no
// register.ts and no tool reads the kind except to hand it, as an argument, to a model-text function
// built on assistantWords; none branches on it. Also pins the Origin behaviour of /mcp (G17).
import { beforeAll, describe, expect, it } from "vitest";
import registerSource from "../src/mcp/register.ts?raw";
import { mcpRpc } from "./helpers/oauth-flow.ts";
import { accountWithClaude, callTool } from "./helpers/phase3.ts";
import {
  accountWithAssistant,
  accountWithConfidentialLeChat,
  grantBehind,
} from "./helpers/phase11.ts";
import { post } from "./helpers/signin.ts";

const coreSources = import.meta.glob("../src/core/**/*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
});
const toolSources = import.meta.glob("../src/mcp/tools/*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
});

// Source without comments, so that a sentence about the assistant is not read as code.
function codeOf(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

const VALUE_IMPORT =
  /import\s+(?!type\b)[^;]*?from\s*["'][^"']*oauth\/assistant(?:\.ts)?["']/s;
const ANY_IMPORT = /["'][^"']*oauth\/assistant(?:\.ts)?["']/;
// A decision on the kind: a condition, a comparison, a boolean mix or a ternary whose operand is the
// assistant, or a comparison with one of the kinds.
const KIND_NAMES = "claude|chatgpt|lechat|other|local|legacy";
const BRANCHES: [string, RegExp][] = [
  ["if on the assistant", /\bif\s*\([^)]*\bassistant\b/],
  ["switch on the assistant", /\bswitch\s*\([^)]*\bassistant\b/],
  ["case of a kind", new RegExp(`\\bcase\\s+["'](?:${KIND_NAMES})["']`)],
  [
    "comparison of the assistant",
    /\bassistant\s*(?:===|!==|==|!=|&&|\|\|)|(?:&&|\|\|)\s*[\w.]*\bassistant\b/,
  ],
  [
    "comparison with a kind",
    /(?:===|!==|==|!=)\s*["'](?:chatgpt|lechat|other|local|legacy)["']/,
  ],
  ["ternary on the assistant", /\bassistant\s*\?(?![?.:])/],
];

function branchesIn(source: string): string[] {
  const code = codeOf(source);
  return BRANCHES.filter(([, pattern]) => pattern.test(code)).map(
    ([name]) => name,
  );
}

describe("the policy sources never read the assistant", () => {
  it("reads the sources it claims to read", () => {
    const core = Object.keys(coreSources);
    expect(core.length).toBeGreaterThan(20);
    expect(core.some((path) => path.endsWith("/policy/limits.ts"))).toBe(true);
    expect(core.some((path) => path.endsWith("/send-message.ts"))).toBe(true);
    const tools = Object.keys(toolSources);
    expect(tools.length).toBeGreaterThanOrEqual(15);
    for (const name of [
      "open-message.ts",
      "send-message.ts",
      "list-inbox.ts",
    ]) {
      expect(
        tools.some((path) => path.endsWith(`/${name}`)),
        name,
      ).toBe(true);
    }
    expect(registerSource.length).toBeGreaterThan(100);
  });

  it("src/core and register.ts do not mention the assistant at all, nor import oauth/assistant", () => {
    for (const [path, source] of Object.entries(coreSources)) {
      expect(ANY_IMPORT.test(source), path).toBe(false);
      expect(/assistant/i.test(codeOf(source)), path).toBe(false);
    }
    expect(ANY_IMPORT.test(registerSource)).toBe(false);
    expect(/assistant/i.test(codeOf(registerSource))).toBe(false);
  });

  it("the tools import no value from oauth/assistant and never branch on the assistant", () => {
    for (const [path, source] of Object.entries(toolSources)) {
      expect(VALUE_IMPORT.test(source), `${path} value import`).toBe(false);
      expect(branchesIn(source), path).toEqual([]);
    }
  });

  it("the tools use the assistant only as an argument handed to a model-text function, or as a typed field", () => {
    for (const [path, source] of Object.entries(toolSources)) {
      const code = codeOf(source).replace(
        /import type \{[^}]*\} from "[^"]*oauth\/assistant\.ts";/g,
        "",
      );
      const uses = code.match(/[^\n]*\bassistant\b[^\n]*/g) ?? [];
      for (const line of uses) {
        const allowed =
          // an argument handed to a call, on the line of the call or on its own line, or a field
          // copied to a dependency object: unknownAccountText(meta.assistant), f(x, deps.assistant),
          // assistant: meta.assistant,
          /(?:[(,]\s*|^\s*(?:assistant:\s*)?)(?:ctx\.)?(?:meta|deps)\.assistant\s*(?:\)|,|$)/.test(
            line,
          ) ||
          // a default handed to the words of the legacy Claude
          /^\s*(?:ctx\.)?meta\.assistant \?\? "legacy",\s*$/.test(line) ||
          // the typed optional field of the dependencies
          /^\s*assistant\?: AssistantWordsKind;\s*$/.test(line);
        expect(allowed, `${path}: ${line.trim()}`).toBe(true);
      }
    }
  });

  it("the detector is not vacuous: it catches the branches a policy could grow", () => {
    const bad = [
      'if (meta.assistant === "chatgpt") { limit = 1; }',
      "if (meta.assistant) { hold(); }",
      'switch (meta.assistant) { case "lechat": break; }',
      'const strict = kind === "other";',
      "const hold = assistant ? hold : release;",
      "const ok = meta.assistant && other;",
    ];
    for (const snippet of bad) {
      expect(branchesIn(snippet), snippet).not.toEqual([]);
    }
    const fine = [
      "return failure(unknownAccountText(meta.assistant), 'refused');",
      "const text = enabled ? remindersOnText(x, meta.assistant) : remindersOffText(meta.assistant);",
      'meta.assistant ?? "legacy",',
      "// if (meta.assistant === 'chatgpt') is only a comment",
    ];
    for (const snippet of fine) {
      expect(branchesIn(snippet), snippet).toEqual([]);
    }
    expect(
      VALUE_IMPORT.test(
        'import { assistantWords } from "../../oauth/assistant.ts";',
      ),
    ).toBe(true);
    expect(
      VALUE_IMPORT.test(
        'import type { AssistantWordsKind } from "../../oauth/assistant.ts";',
      ),
    ).toBe(false);
  });
});

// G17, decided in 11-07: /mcp is authenticated by a bearer token (never by cookies), so an Origin
// check adds no CSRF protection there, but a wrong 403 would silently break a supported assistant
// whose web client may send its own Origin. Exactly four extra origins pass, whatever the assistant
// of the grant: https://claude.ai, https://claude.com, https://chatgpt.com and
// https://chat.mistral.ai. Everything else keeps the 403 as a JSON-RPC error, near misses included
// (another scheme, a port, a sub-domain, a look-alike host, « null »). An absent Origin passes.
// The owner check of WINDOWS.md confirms what the real assistants send.
describe("the Origin of /mcp: four assistant origins pass, every other is refused (G17)", () => {
  const ping = {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: "ping", arguments: {} },
  };
  const ALLOWED = [
    "https://claude.ai",
    "https://claude.com",
    "https://chatgpt.com",
    "https://chat.mistral.ai",
  ];
  const REFUSED = [
    "https://evil.example",
    "http://claude.ai",
    "http://chatgpt.com",
    "https://claude.ai:8443",
    "https://chatgpt.com:444",
    "https://www.chatgpt.com",
    "https://api.chat.mistral.ai",
    "https://mistral.ai",
    "https://chat.openai.com",
    "https://claude.ai.evil.example",
    "https://evilchatgpt.com",
    "https://claude.com/",
    "https://chatgpt.com.evil.example",
    "null",
  ];

  async function accounts() {
    return [
      ["claude", await accountWithClaude("p11-pb-claude")],
      ["chatgpt", await accountWithAssistant("p11-pb-chatgpt", "chatgpt")],
      ["lechat", await accountWithConfidentialLeChat("p11-pb-lechat")],
      ["other", await accountWithAssistant("p11-pb-other", "other")],
    ] as const;
  }

  let world: Awaited<ReturnType<typeof accounts>>;
  beforeAll(async () => {
    world = await accounts();
  }, 120_000);

  it("passes without Origin and with each of the four assistant origins, for every kind of grant", async () => {
    for (const [kind, account] of world) {
      const without = await mcpRpc(account.token, ping, {
        protocolVersion: "2025-06-18",
      });
      expect(without.status, `${kind} without Origin`).toBe(200);
      expect(without.body?.error, `${kind} without Origin`).toBeUndefined();
      expect((await callTool(account.token, "ping", {})).isError, kind).toBe(
        false,
      );
      for (const origin of ALLOWED) {
        const answered = await mcpRpc(account.token, ping, {
          protocolVersion: "2025-06-18",
          headers: { Origin: origin },
        });
        expect(answered.status, `${kind} ${origin}`).toBe(200);
        expect(answered.body?.error, `${kind} ${origin}`).toBeUndefined();
        expect(
          answered.body?.result?.structuredContent?.pong,
          `${kind} ${origin}`,
        ).toBe(true);
      }
    }
  });

  it("refuses every other origin with 403 as a JSON-RPC error, near misses included", async () => {
    for (const [kind, account] of world) {
      for (const origin of REFUSED) {
        const refused = await mcpRpc(account.token, ping, {
          protocolVersion: "2025-06-18",
          headers: { Origin: origin },
        });
        expect(refused.status, `${kind} ${origin}`).toBe(403);
        expect(refused.body?.jsonrpc, `${kind} ${origin}`).toBe("2.0");
        expect(refused.body?.error?.code, `${kind} ${origin}`).toBeTypeOf(
          "number",
        );
        expect(refused.body?.result, `${kind} ${origin}`).toBeUndefined();
      }
    }
  });

  it("keeps the same-origin POST checks of the web pages untouched: a foreign Origin on a page POST still gets 403", async () => {
    const account = world[1][1];
    const grant = await grantBehind(account.token);
    expect(grant).not.toBeNull();
    // The path only needs a grant id of the shape; the origin check runs before any lookup.
    for (const origin of ["https://chatgpt.com", "https://claude.ai"]) {
      const refused = await post(
        "/appareils/grant-not-looked-up/retirer",
        {},
        { cookie: account.cookie, headers: { Origin: origin } },
      );
      expect(refused.status, origin).toBe(403);
    }
  });
});
