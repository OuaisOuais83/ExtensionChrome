// Plan 11-03 (11-CONTEXT G6, G7, G8, G22; 11-UI-SPEC D181 and « Model-facing text »): every sentence
// that names the caller's own assistant follows the kind of the grant, and nothing else differs
// between assistants. One scenario per kind (a Claude sender, a reader connected through the
// assistant under test) drives the real tools through /mcp; the unknown-account branch and the
// legacy grant (props written before phase 11) are driven in-process and through the handler.
//
// G8 (threat T-11-10): the answer of a chatgpt, lechat or other grant, after replacing the G7 words
// by the Claude words and normalising ids and timestamps, equals the answer of a claude grant. A
// branch that changed more than words would break that equality.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { mcpApiHandler } from "../src/mcp/handler.ts";
import { type AssistantKind, assistantWords } from "../src/oauth/assistant.ts";
import {
  assertServerAuthoredAnswer,
  assertServerAuthoredText,
} from "./helpers/compromised-model.ts";
import {
  type ListedTool,
  normalise as normaliseTools,
  sortKeys,
} from "./helpers/golden.ts";
import { callInProcess, listToolsInProcess } from "./helpers/in-process.ts";
import { captureConsole, mcpRpc } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  insertContactPair,
  sampleBrief,
  type ToolCall,
} from "./helpers/phase3.ts";
import { acceptedMessage, openMessage } from "./helpers/phase4.ts";
import { deliveredSkill, installOnWeb, sampleSkill } from "./helpers/phase9.ts";
import { accountWithAssistant } from "./helpers/phase11.ts";
import golden from "./tool-surface.golden.json";
import invitationsGolden from "./tool-surface.invitations.golden.json";

const BASE = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
const PRODUCT = env.PRODUCT_NAME;

const KINDS = ["claude", "chatgpt", "lechat", "other", "local"] as const;
type Kind = (typeof KINDS)[number];
const NEUTRAL_KINDS: readonly Kind[] = ["chatgpt", "lechat", "other"];

function isNeutral(kind: Kind): boolean {
  return NEUTRAL_KINDS.includes(kind);
}

// The words of G7, written out literally (the test does not read them from the module under test).
const CLAUDE_WORDS = {
  demonstrative: "ce Claude",
  whoami: "Ce Claude est relié",
  inside: "dans Claude",
  toward: "à Claude",
  from: "depuis Claude",
  forReading: "pour Claude",
};
const NEUTRAL_WORDS = {
  demonstrative: "cet assistant",
  whoami: "Cet assistant est relié",
  inside: "dans votre assistant",
  toward: "à votre assistant",
  from: "depuis votre assistant",
  forReading: "pour votre assistant",
};

function wordsOf(kind: Kind) {
  return isNeutral(kind) ? NEUTRAL_WORDS : CLAUDE_WORDS;
}

// The neutral words back to the Claude words: the one replacement G8 allows.
function toClaudeWords(text: string): string {
  return text
    .replaceAll("Cet assistant est relié", "Ce Claude est relié")
    .replaceAll("cet assistant", "ce Claude")
    .replaceAll("dans votre assistant", "dans Claude")
    .replaceAll("à votre assistant", "à Claude")
    .replaceAll("depuis votre assistant", "depuis Claude")
    .replaceAll("pour votre assistant", "pour Claude");
}

interface Scenario {
  kind: Kind;
  sender: ClaudeAccount;
  reader: ClaudeAccount;
  skillId: string;
  acceptedId: string;
  deliveredId: string;
  answers: Record<string, ToolCall>;
  // The mcp_request lines of one ping through /mcp.
  pingLog: Record<string, unknown>[];
}

const HEAVY_READ_ONCE = (() => {
  const emoji = (count: number) => "\u{1f600}".repeat(count);
  return {
    title: emoji(120),
    objective: emoji(2000),
    context: emoji(12000),
    decisions: emoji(4000),
    constraints: emoji(1000),
    open_questions: emoji(1000),
  };
})();

async function runScenario(kind: Kind): Promise<Scenario> {
  const sender = await accountWithClaude(`aw-${kind}-s`, "Alice Expéditrice");
  const reader = await accountWithAssistant(
    `aw-${kind}-r`,
    kind,
    "Bruno Lecteur",
  );
  await insertContactPair(sender.id, reader.id);
  const answers: Record<string, ToolCall> = {};

  // What the sender gave the reader first: a delivered brief, an accepted one and a delivered skill
  // (the sender reads nothing yet, so none of these is held).
  const delivered = await callTool(sender.token, "send_message", {
    to: reader.email,
    ...sampleBrief("livré"),
  });
  const deliveredId = String(delivered.structured?.messageId);
  const accepted = await acceptedMessage(
    sender,
    reader,
    sampleBrief("accepté"),
  );
  const skill = await deliveredSkill({ a: sender, b: reader }, sampleSkill());

  // What the reader gave the sender: one accepted brief, one accepted then read by the sender's Claude.
  await acceptedMessage(reader, sender, sampleBrief("sortant-a"));
  const toRead = await acceptedMessage(
    reader,
    sender,
    sampleBrief("sortant-b"),
  );
  const readBySender = await openMessage(sender.token, toRead.id);
  if (readBySender.isError) {
    throw new Error(`open failed: ${readBySender.text}`);
  }

  answers.whoami = await callTool(reader.token, "whoami", {});
  answers.inbox1 = await callTool(reader.token, "list_inbox", {});
  answers.inbox2 = await callTool(reader.token, "list_inbox", {});
  answers.off = await callTool(reader.token, "set_reminders", {
    enabled: false,
  });
  answers.inbox3 = await callTool(reader.token, "list_inbox", {});
  answers.on = await callTool(reader.token, "set_reminders", { enabled: true });
  answers.readOnce = await callTool(reader.token, "send_message", {
    to: sender.email,
    ...HEAVY_READ_ONCE,
    read_once: true,
  });
  const installed = await installOnWeb(reader, skill.messageId);
  if (installed.status !== 303) {
    throw new Error(`install answered ${installed.status}`);
  }
  answers.refusedSkill = await callTool(reader.token, "set_reminders", {
    enabled: false,
  });
  answers.open = await openMessage(reader.token, accepted.id);
  answers.sent = await callTool(reader.token, "list_sent", {});
  answers.held = await callTool(reader.token, "send_message", {
    to: sender.email,
    ...sampleBrief("retenu"),
  });

  const capture = captureConsole();
  try {
    await callTool(reader.token, "ping", {});
  } finally {
    capture.restore();
  }
  const pingLog = capture.lines
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter((line) => line.event === "mcp_request");

  return {
    kind,
    sender,
    reader,
    skillId: skill.messageId,
    acceptedId: accepted.id,
    deliveredId,
    answers,
    pingLog,
  };
}

function lineOf(text: string, id: string): string {
  const line = text.split("\n").find((entry) => entry.includes(id));
  if (line === undefined) {
    throw new Error(`no line for ${id}`);
  }
  return line;
}

// Ids, timestamps and the two e-mail addresses of a scenario, replaced by placeholders: what is
// left is the shape of the answer.
function normalised(scenario: Scenario, text: string): string {
  return text
    .replaceAll(scenario.sender.email, "<S>")
    .replaceAll(scenario.reader.email, "<R>")
    .replace(/DONNEES_NON_FIABLES_[A-Za-z0-9_-]{22}/g, "DONNEES_<NONCE>")
    .replace(/msg_[A-Za-z0-9_-]{22}/g, "<MSG>")
    .replace(/[0-9a-f]{32}/g, "<HEX>")
    .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z/g, "<TIME>")
    .replace(/\d{4}-\d\d-\d\d/g, "<DAY>");
}

const scenarios = new Map<Kind, Scenario>();

function scenarioOf(kind: Kind): Scenario {
  const found = scenarios.get(kind);
  if (!found) {
    throw new Error(`no scenario for ${kind}`);
  }
  return found;
}

beforeAll(async () => {
  for (const kind of KINDS) {
    scenarios.set(kind, await runScenario(kind));
  }
}, 240_000);

describe("the words of G7 follow the kind of the grant (through /mcp)", () => {
  for (const kind of KINDS) {
    describe(kind, () => {
      it("whoami says which assistant is linked", () => {
        const s = scenarioOf(kind);
        const w = wordsOf(kind);
        expect(s.answers.whoami?.isError).toBe(false);
        expect(s.answers.whoami?.blocks[0]).toBe(
          `${w.whoami} au compte de Bruno Lecteur (${s.reader.email}) sur ${PRODUCT}.`,
        );
      });

      it("set_reminders answers with the words of the assistant (off, on, locked by a skill)", () => {
        const s = scenarioOf(kind);
        const w = wordsOf(kind);
        expect(s.answers.off?.blocks[0]).toBe(
          `Rappels ${w.inside} : désactivés. Les e-mails et les notifications du navigateur ne changent pas. Le réglage figure aussi sur la page Notifications du site.`,
        );
        expect(s.answers.on?.blocks[0]).toBe(
          `Rappels ${w.inside} : activés. Un message en attente de décision est signalé au plus une fois toutes les 24 heures.`,
        );
        expect(s.answers.refusedSkill?.isError).toBe(true);
        expect(s.answers.refusedSkill?.blocks[0]).toBe(
          `Les rappels ne se désactivent pas ${w.from} tant qu'une skill reçue est installée sur ce compte. Ce réglage se fait sur ${BASE}/notifications.`,
        );
      });

      it("list_inbox opens with the right reminders line, and ends a signalled row with the right words", () => {
        const s = scenarioOf(kind);
        const w = wordsOf(kind);
        const inbox1 = s.answers.inbox1?.text ?? "";
        const inbox2 = s.answers.inbox2?.text ?? "";
        const inbox3 = s.answers.inbox3?.text ?? "";
        // Any tool answer that carries the pending count already signals the delivered rows, so
        // the first listing is the first to show « Déjà signalé » too.
        expect(inbox1).not.toContain("Rappels");
        expect(inbox3.startsWith(`Rappels ${w.inside} : désactivés.\n`)).toBe(
          true,
        );
        const signalled = lineOf(inbox2, s.deliveredId);
        expect(signalled).toMatch(
          new RegExp(
            ` Déjà signalé ${w.toward} le \\d{4}-\\d\\d-\\d\\dT[0-9:.]+Z\\.$`,
          ),
        );
      });

      it("a skill row says where the skill is installed, with the right words", () => {
        const s = scenarioOf(kind);
        const w = wordsOf(kind);
        const row = lineOf(s.answers.inbox1?.text ?? "", s.skillId);
        expect(row).toContain(
          ` Ce message est une skill : elle s'examine et s'installe sur une page web, jamais ${w.from}.`,
        );
      });

      it("the refusal of a read-once brief that cannot fit one page names the right words", () => {
        const s = scenarioOf(kind);
        const w = wordsOf(kind);
        expect(s.answers.readOnce?.isError).toBe(true);
        expect(s.answers.readOnce?.blocks[0]).toBe(
          `Brief refusé : un brief à lecture unique doit tenir dans une seule page de lecture ${w.forReading}, et celui-ci est trop volumineux. Rien n'a été envoyé.`,
        );
      });

      it("every caller-side answer is server-authored and a neutral caller never reads « Claude »", () => {
        const s = scenarioOf(kind);
        for (const name of [
          "whoami",
          "off",
          "on",
          "refusedSkill",
          "readOnce",
          "held",
        ]) {
          const answer = s.answers[name];
          for (const block of answer?.blocks ?? []) {
            assertServerAuthoredAnswer(block, { base: BASE });
            if (isNeutral(kind)) {
              expect(block, `${kind} ${name}`).not.toContain("Claude");
            }
          }
        }
        if (isNeutral(kind)) {
          for (const name of ["inbox1", "inbox2", "inbox3", "sent"]) {
            expect(s.answers[name]?.text, `${kind} ${name}`).not.toContain(
              "Claude",
            );
          }
        }
      });
    });
  }
});

// Plan 11-03 Task 2 (G7, recipient side): list_sent speaks of the assistant of the RECIPIENT, who may
// use ChatGPT or Le Chat, so its two state sentences are neutral for every caller, Claude included
// (a deliberate change of Claude-facing bytes, recorded in the UI-SPEC).
describe("list_sent names the recipient's assistant neutrally, for every caller", () => {
  for (const kind of KINDS) {
    it(`${kind}: accepted, not yet read, and read, in the neutral words`, () => {
      const s = scenarioOf(kind);
      const text = s.answers.sent?.text ?? "";
      expect(text).toMatch(
        /accepté par le destinataire le \d{4}-\d\d-\d\dT[0-9:.]+Z, pas encore transmis à son assistant, lisible jusqu'au /,
      );
      expect(text).toMatch(
        /transmis à l'assistant du destinataire le \d{4}-\d\d-\d\dT[0-9:.]+Z, lisible jusqu'au /,
      );
      expect(text).not.toContain("son Claude");
      expect(text).not.toContain("Claude du destinataire");
      expect(text).not.toContain("Claude");
      for (const line of text.split("\n")) {
        assertServerAuthoredText(line, { base: BASE });
      }
    });
  }
});

describe("G8: nothing but the words differs between assistants", () => {
  const ANSWERS = [
    "whoami",
    "inbox1",
    "inbox2",
    "inbox3",
    "off",
    "on",
    "readOnce",
    "refusedSkill",
    "open",
    "sent",
    "held",
  ];

  it("the scenarios are comparable: the Claude answers are the Claude baseline", () => {
    const baseline = scenarioOf("claude");
    for (const name of ANSWERS) {
      expect(baseline.answers[name]?.text.length, name).toBeGreaterThan(0);
    }
    // The held answer really is a held send, and the open answer really holds the brief.
    expect(baseline.answers.held?.structured?.status).toBe("pending");
    expect(baseline.answers.open?.text).toContain("DONNEES_NON_FIABLES_");
  });

  for (const kind of KINDS.filter((entry) => entry !== "claude")) {
    it(`${kind}: every answer equals the claude one after the G7 words and the placeholders`, () => {
      const baseline = scenarioOf("claude");
      const subject = scenarioOf(kind);
      for (const name of ANSWERS) {
        const expected = normalised(
          baseline,
          baseline.answers[name]?.text ?? "",
        );
        const actual = normalised(
          subject,
          toClaudeWords(subject.answers[name]?.text ?? ""),
        );
        expect(actual, `${kind} ${name}`).toBe(expected);
      }
    });
  }

  it("the structured content and the error flags are equal across kinds too", () => {
    const baseline = scenarioOf("claude");
    for (const kind of KINDS.filter((entry) => entry !== "claude")) {
      const subject = scenarioOf(kind);
      for (const name of ANSWERS) {
        expect(subject.answers[name]?.isError, `${kind} ${name}`).toBe(
          baseline.answers[name]?.isError,
        );
        expect(
          Object.keys(subject.answers[name]?.structured ?? {}).sort(),
          `${kind} ${name}`,
        ).toEqual(Object.keys(baseline.answers[name]?.structured ?? {}).sort());
      }
    }
  });

  it("the tools/list of every kind is the pinned surface, byte for byte", async () => {
    for (const kind of KINDS) {
      const token = scenarioOf(kind).reader.token;
      const listed = await mcpRpc(
        token,
        { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
        { protocolVersion: "2025-06-18" },
      );
      expect(listed.status).toBe(200);
      const tools = (listed.body?.result?.tools ?? []) as ListedTool[];
      expect(JSON.stringify(normaliseTools(tools)), kind).toBe(
        JSON.stringify(invitationsGolden.map((tool) => sortKeys(tool))),
      );
    }
    // Invitations closed (production): the same for a neutral kind, in-process.
    const closed = { ...env, INVITATIONS_ENABLED: "false" } as unknown as Env;
    for (const kind of KINDS) {
      const tools = (await listToolsInProcess(
        closed,
        scenarioOf(kind).reader.id,
        kind,
      )) as ListedTool[];
      expect(JSON.stringify(normaliseTools(tools)), kind).toBe(
        JSON.stringify(golden.map((tool) => sortKeys(tool))),
      );
    }
  });
});

describe("unknown account (the user row is gone)", () => {
  const BRIEF = sampleBrief();
  const CALLS: Array<[string, Record<string, unknown>]> = [
    ["ping", {}],
    ["whoami", {}],
    ["find_contacts", { query: "zz" }],
    ["send_message", { to: "x@y.example", ...BRIEF }],
    ["reply_to_message", { message_id: "msg_x", text: "a" }],
    ["share_skill", { to: "x@y.example", skill_md: sampleSkill() }],
    ["send_brief_version", { message_id: "msg_x", ...BRIEF }],
    ["send_to_list", { list: "Liste", ...BRIEF }],
    ["open_message", { id: "msg_x" }],
    ["list_inbox", {}],
    ["set_reminders", { enabled: true }],
    ["list_sent", {}],
  ];

  for (const kind of KINDS) {
    it(`${kind}: every tool that has the branch answers with the right words`, async () => {
      const expected = `Compte inconnu : reconnectez ${wordsOf(kind).demonstrative}.`;
      for (const [tool, args] of CALLS) {
        const call = await callInProcess(
          env as unknown as Env,
          `u-unknown-aw-${kind}`,
          tool,
          args,
          kind,
        );
        expect(call.isError, `${kind} ${tool}`).toBe(true);
        expect(call.blocks[0], `${kind} ${tool}`).toBe(expected);
      }
    });
  }

  it("a grant without a kind (written before phase 11) gets the Claude words", async () => {
    for (const [tool, args] of CALLS) {
      const call = await callInProcess(
        env as unknown as Env,
        "u-unknown-aw-legacy",
        tool,
        args,
      );
      expect(call.blocks[0], tool).toBe(
        "Compte inconnu : reconnectez ce Claude.",
      );
    }
  });
});

// The legacy method (recorded in the SUMMARY): a real, active grant of a Claude account whose props
// are replaced, in the context handed to the handler, by props without a kind: the shape every grant
// written before phase 11 has. The pattern of durability.test.ts.
async function viaHandlerWithoutKind(
  account: ClaudeAccount,
  body: unknown,
): Promise<{ text: string; lines: Record<string, unknown>[] }> {
  const request = new Request(`${BASE}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${account.token}`,
      "MCP-Protocol-Version": "2025-06-18",
    },
    body: JSON.stringify(body),
  });
  const ctx = {
    props: { userId: account.id, authorizedAt: new Date().toISOString() },
    auth: {
      token: account.token,
      audience: `${BASE}/mcp`,
      scope: ["mcp:tools"],
      userId: account.id,
      clientId: "legacy-client",
    },
    waitUntil() {},
    passThroughOnException() {},
  } as unknown as ExecutionContext;
  const capture = captureConsole();
  let response: Response;
  try {
    response = await mcpApiHandler.fetch(request, env as unknown as Env, ctx);
  } finally {
    capture.restore();
  }
  expect(response.status).toBe(200);
  const raw = await response.text();
  const payload = raw.includes("data:")
    ? (raw
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim())
        .filter(Boolean)
        .at(-1) ?? "{}")
    : raw;
  const parsed = JSON.parse(payload) as {
    result?: { content?: { text: string }[] };
  };
  return {
    text: (parsed.result?.content ?? []).map((item) => item.text).join("\n"),
    lines: capture.lines.map(
      (line) => JSON.parse(line) as Record<string, unknown>,
    ),
  };
}

describe("a grant written before phase 11 (props without a kind)", () => {
  it("is served with the Claude words and logged as legacy", async () => {
    const account = scenarioOf("claude").reader;
    const call = await viaHandlerWithoutKind(account, {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "whoami", arguments: {} },
    });
    expect(call.text.startsWith("Ce Claude est relié au compte")).toBe(true);
    const request = call.lines.filter((line) => line.event === "mcp_request");
    expect(request).toHaveLength(1);
    expect(request[0]?.assistant).toBe("legacy");
  });
});

describe("mcp_request log lines (G22)", () => {
  // The keys of an mcp_request line at 58b2066, and the one this plan adds.
  const KEYS_BEFORE = [
    "event",
    "method",
    "route",
    "status",
    "ms",
    "era",
    "rpcMethod",
    "tool",
    "argBytes",
    "clientName",
    "clientVersion",
    "clientCaps",
  ];

  for (const kind of KINDS) {
    it(`${kind}: the line carries the kind and nothing else new`, () => {
      const lines = scenarioOf(kind).pingLog;
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) {
        expect(line.assistant).toBe(kind);
        for (const key of Object.keys(line)) {
          expect([...KEYS_BEFORE, "assistant"], key).toContain(key);
        }
        const text = JSON.stringify(line);
        expect(text).not.toContain("chatgpt.com");
        expect(text).not.toContain("mistral.ai");
        expect(text).not.toContain("assistant.example");
      }
    });
  }

  it("the words table of the module is the one this test writes out", () => {
    for (const kind of KINDS) {
      const words = assistantWords(kind as AssistantKind);
      const expected = wordsOf(kind);
      expect(words.demonstrative).toBe(expected.demonstrative);
      expect(words.inside).toBe(expected.inside);
      expect(words.toward).toBe(expected.toward);
      expect(words.from).toBe(expected.from);
      expect(words.forReading).toBe(expected.forReading);
    }
  });
});
