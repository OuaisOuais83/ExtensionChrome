// Tracer of phase 10 (plan 10-04, BRIEF-03 to BRIEF-05): Claude learns the structure of a template
// with get_brief_template and sends a brief with a template, actions or read once; the options reach
// the stored row and the receipt, a refusal names the rule and nothing is written, and a held brief
// carries its options to the confirmation page. The second describe (« on the pages ») proves that
// both people see the options before they decide.
import { env } from "cloudflare:workers";
import { BRIEF_TEMPLATES, TEMPLATE_IDS, type TemplateId } from "@relay/shared";
import { beforeAll, describe, expect, it } from "vitest";
import {
  OPTION_FOR_CONTACT_ONLY_TEXT,
  optionRefusalText,
  RECEIPT_READ_ONCE_LINE,
  receiptActionsLine,
  receiptTemplateLine,
  templateAnswerText,
} from "../src/read/model-text.ts";
import { assertServerAuthoredAnswer } from "./helpers/compromised-model.ts";
import { captureConsole, mcpRpc } from "./helpers/oauth-flow.ts";
import {
  type ClaudeAccount,
  callTool,
  countRows,
  sampleBrief,
} from "./helpers/phase3.ts";
import {
  openMessage,
  pendingRows,
  seedAcceptedMessage,
  tableSnapshot,
  taintOf,
} from "./helpers/phase4.ts";
import {
  briefPair,
  messageOptionsRow,
  pendingOptionsRow,
  templatedBrief,
} from "./helpers/phase10.ts";

const BASE = env.PUBLIC_BASE_URL.replace(/\/+$/, "");

// The tool arguments of a templated brief (snake_case, as Claude sends them).
function templatedArgs(id: TemplateId, tag = ""): Record<string, string> {
  const brief = templatedBrief(id, tag);
  return {
    title: brief.title,
    objective: brief.objective,
    context: brief.context,
    decisions: brief.decisions,
    constraints: brief.constraints,
    open_questions: brief.openQuestions,
  };
}

interface ListedTool {
  name: string;
  title?: string;
  description?: string;
  annotations?: Record<string, unknown>;
  inputSchema?: {
    properties?: Record<
      string,
      {
        type?: string;
        enum?: string[];
        description?: string;
        minItems?: number;
        maxItems?: number;
        items?: { type?: string; maxLength?: number };
      }
    >;
    required?: string[];
  };
}

async function listTools(token: string): Promise<ListedTool[]> {
  const listed = await mcpRpc(
    token,
    { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
    { protocolVersion: "2025-06-18" },
  );
  return (listed.body?.result?.tools ?? []) as ListedTool[];
}

describe("from Claude", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;

  beforeAll(async () => {
    ({ a, b } = await briefPair("p10-tpl"));
  }, 60_000);

  it("lists get_brief_template as a read-only closed-world tool and the three options of send_message", async () => {
    const tools = await listTools(a.token);
    const entry = tools.find((tool) => tool.name === "get_brief_template");
    expect(entry?.title).toBe("Lire la structure d'un modèle de brief");
    expect(entry?.annotations).toEqual({
      title: "Lire la structure d'un modèle de brief",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(entry?.inputSchema?.properties?.template?.enum).toEqual([
      "passation",
      "freelance",
      "integration",
    ]);
    expect(entry?.inputSchema?.required).toEqual(["template"]);
    const send = tools.find((tool) => tool.name === "send_message");
    const properties = send?.inputSchema?.properties ?? {};
    expect(properties.template?.enum).toEqual([
      "passation",
      "freelance",
      "integration",
    ]);
    expect(properties.read_once?.type).toBe("boolean");
    expect(properties.actions).toMatchObject({
      type: "array",
      minItems: 1,
      maxItems: 10,
      items: { type: "string", maxLength: 600 },
    });
    // The required list does not move: every option is optional.
    expect(send?.inputSchema?.required).toEqual([
      "to",
      "title",
      "objective",
      "context",
      "decisions",
      "constraints",
      "open_questions",
    ]);
  });

  it("answers, for each template, the label line, every heading and the closing line, and reads nothing", async () => {
    const before = await tableSnapshot([
      "message",
      "pending_send",
      "read_taint",
      "brief_invitation",
    ]);
    for (const id of TEMPLATE_IDS) {
      const answer = await callTool(a.token, "get_brief_template", {
        template: id,
      });
      expect(answer.isError, answer.text).toBe(false);
      const first = answer.blocks[0] ?? "";
      expect(first).toBe(templateAnswerText(id));
      expect(first.split("\n")[0]).toBe(
        `Modèle ${BRIEF_TEMPLATES[id].label} : rubriques attendues par champ.`,
      );
      for (const field of Object.values(BRIEF_TEMPLATES[id].fields)) {
        for (const heading of field.headings) {
          expect(first).toContain(heading);
        }
      }
      assertServerAuthoredAnswer(first, { base: BASE });
    }
    // An identifier outside the three is refused by the schema.
    const unknown = await callTool(a.token, "get_brief_template", {
      template: "inconnu",
    });
    expect(unknown.isError).toBe(true);
    expect(
      await tableSnapshot([
        "message",
        "pending_send",
        "read_taint",
        "brief_invitation",
      ]),
    ).toBe(before);
  });

  it("sends a brief with a template and every heading: the message row and the receipt carry the template", async () => {
    const sent = await callTool(a.token, "send_message", {
      to: b.email,
      ...templatedArgs("passation", "direct"),
      template: "passation",
    });
    expect(sent.isError, sent.text).toBe(false);
    expect(sent.structured?.status).toBe("sent");
    expect(sent.blocks[0]).toContain(receiptTemplateLine("passation"));
    expect(sent.blocks[0]).not.toContain(RECEIPT_READ_ONCE_LINE);
    assertServerAuthoredAnswer(sent.blocks[0] ?? "", { base: BASE });
    const row = await messageOptionsRow(String(sent.structured?.messageId));
    expect(row).toEqual({
      read_once: 0,
      template: "passation",
      action_count: 0,
      list_send_id: null,
      canon_v: 1,
    });
    // The same call again is a duplicate and says the same options.
    const again = await callTool(a.token, "send_message", {
      to: b.email,
      ...templatedArgs("passation", "direct"),
      template: "passation",
    });
    expect(again.structured?.status).toBe("duplicate");
    expect(again.blocks[0]).toContain(receiptTemplateLine("passation"));
  });

  it("refuses a templated brief without a heading: the field and the heading are named, nothing is written", async () => {
    const capture = captureConsole();
    const before = await countRows("message", "sender_id = ?1", [a.id]);
    const args = templatedArgs("passation", "sans-rubrique");
    args.context = "Un contexte sans aucune rubrique du modèle.";
    const refused = await callTool(a.token, "send_message", {
      to: b.email,
      ...args,
      template: "passation",
    });
    capture.restore();
    expect(refused.isError).toBe(true);
    expect(refused.text).toBe(
      optionRefusalText(
        {
          rule: "template",
          field: "context",
          heading: "Où en est le dossier :",
        },
        "passation",
      ),
    );
    expect(refused.text).toContain("Où en est le dossier :");
    expect(refused.text).not.toContain("sans aucune rubrique");
    expect(await countRows("message", "sender_id = ?1", [a.id])).toBe(before);
    expect(capture.text()).toContain('"sendOutcome":"refused_option"');
  });

  it("sends a brief with actions as canon v4 and reads the count in the receipt", async () => {
    const sent = await callTool(a.token, "send_message", {
      to: b.email,
      ...sampleBrief("actions"),
      actions: ["Appeler le client", "Envoyer le devis"],
    });
    expect(sent.isError, sent.text).toBe(false);
    expect(sent.blocks[0]).toContain(receiptActionsLine(2));
    const row = await messageOptionsRow(String(sent.structured?.messageId));
    expect(row).toMatchObject({
      read_once: 0,
      template: null,
      action_count: 2,
      canon_v: 4,
    });
    // The receipt hash is the hash of the v4 canonical text, not of the brief alone.
    const plain = await callTool(a.token, "send_message", {
      to: b.email,
      ...sampleBrief("actions"),
    });
    expect(plain.structured?.sha256).not.toBe(sent.structured?.sha256);
  });

  it("sends a read-once brief: the row is flagged and the receipt says the text will be erased", async () => {
    const sent = await callTool(a.token, "send_message", {
      to: b.email,
      ...sampleBrief("une-fois"),
      read_once: true,
    });
    expect(sent.isError, sent.text).toBe(false);
    expect(sent.blocks[0]).toContain(RECEIPT_READ_ONCE_LINE);
    expect(sent.blocks[0]).not.toContain("Actions à suivre");
    const row = await messageOptionsRow(String(sent.structured?.messageId));
    expect(row).toMatchObject({
      read_once: 1,
      template: null,
      action_count: 0,
    });
    // read_once false is the plain brief: no option line, no flag.
    const plain = await callTool(a.token, "send_message", {
      to: b.email,
      ...sampleBrief("une-fois-non"),
      read_once: false,
    });
    expect(plain.blocks[0]).not.toContain(RECEIPT_READ_ONCE_LINE);
    expect(
      (await messageOptionsRow(String(plain.structured?.messageId)))?.read_once,
    ).toBe(0);
  });

  it("refuses read once with actions, and invalid actions, before anything is written", async () => {
    const before = await countRows("message", "sender_id = ?1", [a.id]);
    const both = await callTool(a.token, "send_message", {
      to: b.email,
      ...sampleBrief("both"),
      read_once: true,
      actions: ["Une action"],
    });
    expect(both.isError).toBe(true);
    expect(both.text).toBe(
      optionRefusalText({ rule: "read_once_actions" }, null),
    );
    const blank = await callTool(a.token, "send_message", {
      to: b.email,
      ...sampleBrief("blank"),
      actions: ["Une action", "   "],
    });
    expect(blank.isError).toBe(true);
    expect(blank.text).toBe(
      optionRefusalText(
        { rule: "actions", actionRule: "empty", item: 2 },
        null,
      ),
    );
    // Over the schema bounds (11 items, an item of 601 units) the schema refuses.
    const many = await callTool(a.token, "send_message", {
      to: b.email,
      ...sampleBrief("many"),
      actions: Array.from({ length: 11 }, (_, index) => `Action ${index}`),
    });
    expect(many.isError).toBe(true);
    const long = await callTool(a.token, "send_message", {
      to: b.email,
      ...sampleBrief("long"),
      actions: ["x".repeat(601)],
    });
    expect(long.isError).toBe(true);
    expect(await countRows("message", "sender_id = ?1", [a.id])).toBe(before);
  });

  it("refuses any option on the address path with the fixed sentence and creates no invitation", async () => {
    const invitations = await countRows("brief_invitation");
    const messages = await countRows("message", "sender_id = ?1", [a.id]);
    for (const options of [
      { template: "passation" },
      { read_once: true },
      { actions: ["Une action"] },
    ]) {
      const refused = await callTool(a.token, "send_message", {
        to: "personne",
        to_email: "inconnu.p10@exemple.test",
        ...(options.template === "passation"
          ? templatedArgs("passation", "adresse")
          : sampleBrief("adresse")),
        ...options,
      });
      expect(refused.isError, refused.text).toBe(true);
      expect(refused.text).toBe(OPTION_FOR_CONTACT_ONLY_TEXT);
    }
    expect(await countRows("brief_invitation")).toBe(invitations);
    expect(await countRows("message", "sender_id = ?1", [a.id])).toBe(messages);
    // Without an option the same address still creates its invitation (the phase-6 path is intact).
    const created = await callTool(a.token, "send_message", {
      to: "personne",
      to_email: "inconnu.p10@exemple.test",
      ...sampleBrief("adresse-sans-option"),
    });
    expect(created.isError, created.text).toBe(false);
    expect(created.structured?.status).toBe("invitation");
  });

  it("holds a templated read-once brief after a read: the request carries its options, nothing leaves", async () => {
    const { a: author, b: reader } = await briefPair("p10-tpl-held");
    const received = await seedAcceptedMessage(author.id, reader.id, {
      title: "Reçu",
      body: "Un texte reçu.",
    });
    const opened = await openMessage(reader.token, received);
    expect(opened.isError).toBe(false);
    expect(await taintOf(reader.id)).not.toBeNull();

    const held = await callTool(reader.token, "send_message", {
      to: author.email,
      ...templatedArgs("freelance", "tainted"),
      template: "freelance",
      read_once: true,
    });
    expect(held.isError, held.text).toBe(false);
    expect(held.structured?.status).toBe("pending");
    expect(await countRows("message", "sender_id = ?1", [reader.id])).toBe(0);
    const [pending] = await pendingRows(reader.id);
    const row = await pendingOptionsRow(String(pending?.id));
    expect(row).toMatchObject({
      read_once: 1,
      template: "freelance",
      status: "pending",
    });
  });
});
