// Tracer of phase 10 (plan 10-04, BRIEF-03 to BRIEF-05): Claude learns the structure of a template
// with get_brief_template and sends a brief with a template, actions or read once; the options reach
// the stored row and the receipt, a refusal names the rule and nothing is written, and a held brief
// carries its options to the confirmation page. The second describe (« on the pages ») proves that
// both people see the options before they decide.
import { env } from "cloudflare:workers";
import { BRIEF_TEMPLATES, TEMPLATE_IDS, type TemplateId } from "@relay/shared";
import { beforeAll, describe, expect, it } from "vitest";
import {
  type ListedMessage,
  listInboxText,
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
  committedBrief,
  messageOptionsRow,
  pendingOptionsRow,
  plainBrief,
  templatedBrief,
} from "./helpers/phase10.ts";
import { decode, page, post } from "./helpers/signin.ts";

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

// A fact of a DefinitionList: <dt>term</dt><dd>detail</dd>, read from the decoded markup.
function fact(html: string, term: string): string | null {
  const match = new RegExp(`<dt>${term}</dt>\\s*<dd>(.*?)</dd>`, "s").exec(
    html,
  );
  return match ? decode(match[1] ?? "").replace(/<[^>]+>/g, "") : null;
}

describe("on the pages", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;
  const PRODUCT = env.PRODUCT_NAME;

  beforeAll(async () => {
    ({ a, b } = await briefPair("p10-pages"));
  }, 60_000);

  describe("the recipient decision page and the reading page", () => {
    it("shows the template fact and the read-once warning before the decision, and no text", async () => {
      const { messageId } = await committedBrief(a, b, {
        brief: templatedBrief("integration", "decision"),
        options: { template: "integration", readOnce: true },
      });
      const shown = await page(`/messages/${messageId}`, b.cookie);
      expect(shown.response.status).toBe(200);
      expect(fact(shown.html, "Modèle")).toBe("Intégration");
      expect(fact(shown.html, "Actions à suivre")).toBeNull();
      expect(shown.text).toContain("Brief à lecture unique.");
      expect(shown.text).toContain(
        `Après la première lecture, sur ce site ou par votre Claude, son texte sera effacé de ${PRODUCT} : ni vous ni ${a.email} ne pourrez le rouvrir.`,
      );
      // The warning is a warn Alert, and the page still carries no text of the brief.
      expect(shown.html).toContain("alert alert--warn");
      expect(shown.text).not.toContain("une phrase de réponse");
    });

    it("shows the number of actions as a fact before the decision", async () => {
      const { messageId } = await committedBrief(a, b, {
        brief: plainBrief("decision-actions"),
        actions: ["Premier suivi", "Second suivi"],
      });
      const shown = await page(`/messages/${messageId}`, b.cookie);
      expect(fact(shown.html, "Actions à suivre")).toBe("2 actions");
      expect(fact(shown.html, "Modèle")).toBeNull();
      expect(shown.text).not.toContain("lecture unique");
      expect(shown.text).not.toContain("Premier suivi");
      const single = await committedBrief(a, b, {
        brief: plainBrief("decision-one-action"),
        actions: ["Un seul suivi"],
      });
      expect(
        fact(
          (await page(`/messages/${single.messageId}`, b.cookie)).html,
          "Actions à suivre",
        ),
      ).toBe("1 action");
    });

    it("keeps a brief without options free of every option string", async () => {
      const { messageId } = await committedBrief(a, b, {
        brief: plainBrief("decision-plain"),
      });
      const shown = await page(`/messages/${messageId}`, b.cookie);
      expect(shown.text).not.toContain("Modèle");
      expect(shown.text).not.toContain("Actions à suivre");
      expect(shown.text).not.toContain("lecture unique");
    });

    it("shows the template fact and the actions part inside the untrusted block once accepted", async () => {
      const { messageId } = await committedBrief(a, b, {
        brief: templatedBrief("freelance", "reading"),
        actions: ["Relire le devis", "Appeler Paul"],
        options: { template: "freelance", readOnce: false },
      });
      const accepted = await post(
        `/messages/${messageId}/accepter`,
        {},
        { cookie: b.cookie },
      );
      expect(accepted.status).toBe(303);
      const shown = await page(`/messages/${messageId}`, b.cookie);
      expect(shown.response.status).toBe(200);
      expect(fact(shown.html, "Modèle")).toBe("Brief freelance");
      const block = shown.html.slice(shown.html.indexOf("untrusted"));
      expect(decode(block)).toContain("Actions à suivre");
      expect(decode(block)).toContain("Relire le devis");
      expect(decode(block)).toContain("Appeler Paul");
    });
  });

  describe("list_inbox", () => {
    it("says the template and the number of actions on the row, and nothing on a plain row", async () => {
      const { a: sender, b: reader } = await briefPair("p10-inbox");
      const templated = await committedBrief(sender, reader, {
        brief: templatedBrief("passation", "inbox"),
        options: { template: "passation", readOnce: false },
      });
      const withActions = await committedBrief(sender, reader, {
        brief: plainBrief("inbox-actions"),
        actions: ["Une", "Deux", "Trois"],
      });
      const plain = await committedBrief(sender, reader, {
        brief: plainBrief("inbox-plain"),
      });
      const listed = await callTool(reader.token, "list_inbox", {});
      expect(listed.isError).toBe(false);
      const lineOf = (id: string) =>
        listed.blocks[0]?.split("\n").find((line) => line.includes(id)) ?? "";
      expect(lineOf(templated.messageId)).toContain(
        " Modèle : Passation de dossier.",
      );
      expect(lineOf(templated.messageId)).not.toContain("actions à suivre");
      expect(lineOf(withActions.messageId)).toContain(
        " Contient 3 actions à suivre.",
      );
      expect(lineOf(withActions.messageId)).not.toContain("Modèle");
      const plainLine = lineOf(plain.messageId);
      expect(plainLine).not.toContain("Modèle");
      expect(plainLine).not.toContain("actions à suivre");
      assertServerAuthoredAnswer(listed.blocks[0] ?? "", { base: BASE });
    });

    it("places the option sentences after the reply and skill sentences and before the signalled one", () => {
      const row: ListedMessage = {
        id: `msg_${"A".repeat(22)}`,
        senderEmail: "paul@exemple.test",
        senderName: null,
        createdAt: Date.UTC(2026, 11, 1, 9, 0, 0),
        sizeChars: 120,
        state: "delivered",
        remindedAt: Date.UTC(2026, 11, 1, 10, 0, 0),
        replyTo: { parentId: `msg_${"B".repeat(22)}`, parentCreatedAt: 1 },
        isSkill: true,
        template: "freelance",
        actionCount: 1,
      };
      const line =
        listInboxText({ total: 1, rows: [row], base: BASE }).split("\n")[1] ??
        "";
      const at = (needle: string) => line.indexOf(needle);
      expect(at("Réponse à votre message")).toBeGreaterThan(0);
      expect(at("Ce message est une skill")).toBeGreaterThan(at("Réponse à"));
      expect(at(" Modèle : Brief freelance.")).toBeGreaterThan(
        at("Ce message est une skill"),
      );
      expect(at(" Contient 1 action à suivre.")).toBeGreaterThan(
        at(" Modèle : Brief freelance."),
      );
      expect(at("Déjà signalé à Claude")).toBeGreaterThan(
        at(" Contient 1 action à suivre."),
      );
    });
  });

  describe("the confirmation page of a held brief", () => {
    async function heldBy(
      tag: string,
      extra: Record<string, unknown>,
      brief: Record<string, string>,
    ) {
      const { a: author, b: reader } = await briefPair(`p10-held-${tag}`);
      const received = await seedAcceptedMessage(author.id, reader.id, {
        title: "Reçu",
        body: "Un texte reçu.",
      });
      await openMessage(reader.token, received);
      const held = await callTool(reader.token, "send_message", {
        to: author.email,
        ...brief,
        ...extra,
      });
      expect(held.structured?.status, held.text).toBe("pending");
      const pendingId = String(held.structured?.confirmationUrl)
        .split("/")
        .pop();
      return { reader, pendingId: String(pendingId) };
    }

    it("shows the template and the read-once notice, with no copy button", async () => {
      const { reader, pendingId } = await heldBy(
        "once",
        { template: "freelance", read_once: true },
        templatedArgs("freelance", "held-once"),
      );
      const shown = await page(`/confirmer/${pendingId}`, reader.cookie);
      expect(shown.response.status).toBe(200);
      expect(fact(shown.html, "Modèle")).toBe("Brief freelance");
      expect(fact(shown.html, "Actions à suivre")).toBeNull();
      expect(shown.text).toContain("Lecture unique.");
      expect(shown.text).toContain(
        `Après sa première lecture, le texte sera effacé de ${PRODUCT}. Vous ne pourrez pas le relire non plus.`,
      );
      expect(shown.html).toContain("alert alert--info");
      expect(shown.html).not.toContain("copy-control");
    });

    it("shows the number of actions and the actions in the content block", async () => {
      const { reader, pendingId } = await heldBy(
        "actions",
        { actions: ["Relancer le client", "Archiver le dossier"] },
        sampleBrief("held-actions"),
      );
      const shown = await page(`/confirmer/${pendingId}`, reader.cookie);
      expect(shown.response.status).toBe(200);
      expect(fact(shown.html, "Actions à suivre")).toBe("2");
      expect(fact(shown.html, "Modèle")).toBeNull();
      expect(shown.text).not.toContain("Lecture unique.");
      expect(shown.text).toContain("Relancer le client");
      expect(shown.text).toContain("Archiver le dossier");
    });

    it("renders a held brief without options with none of the option strings", async () => {
      const { reader, pendingId } = await heldBy(
        "plain",
        {},
        sampleBrief("held-plain"),
      );
      const shown = await page(`/confirmer/${pendingId}`, reader.cookie);
      expect(shown.response.status).toBe(200);
      expect(shown.text).not.toContain("Modèle");
      expect(shown.text).not.toContain("Lecture unique");
      expect(fact(shown.html, "Actions à suivre")).toBeNull();
    });
  });
});
