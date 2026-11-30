// send_message through the real /mcp endpoint (plan 03-03): validation refusals of Task 1, then
// the receipt, duplicate and conflict rules of Task 2.
import { beforeAll, describe, expect, it } from "vitest";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";

const CANARY = "CANARY-03-03-REFUSAL";

describe("send_message refuses a malformed brief", () => {
  let sender: ClaudeAccount;
  let recipient: ClaudeAccount;

  beforeAll(async () => {
    sender = await accountWithClaude("alice-validation");
    recipient = await accountWithClaude("bruno-validation");
    await insertContactPair(sender.id, recipient.id);
  });

  async function refused(overrides: Record<string, unknown>) {
    const before = await countRows("message", "sender_id = ?1", [sender.id]);
    const args: Record<string, unknown> = {
      to: recipient.email,
      ...sampleBrief(CANARY),
      ...overrides,
    };
    for (const key of Object.keys(args)) {
      if (args[key] === undefined) {
        delete args[key];
      }
    }
    const result = await callTool(sender.token, "send_message", args);
    expect(result.isError).toBe(true);
    expect(result.structured).toBeUndefined();
    expect(await countRows("message", "sender_id = ?1", [sender.id])).toBe(
      before,
    );
    // Nothing the sender submitted is echoed back.
    expect(result.text).not.toContain(CANARY);
    expect(result.text).not.toContain(recipient.email);
    return result;
  }

  it("names the missing field and echoes no other value", async () => {
    const result = await refused({ open_questions: undefined });
    expect(result.text).toMatch(/open_questions|questions ouvertes/);
    expect(result.text).not.toContain("Lancement");
  });

  it("refuses a two-line title with the fixed sentence", async () => {
    const result = await refused({
      title: `Première ligne ${CANARY}\nSeconde ligne`,
    });
    expect(result.text).toBe(
      "Brief refusé : le champ titre doit tenir sur une ligne. Rien n'a été envoyé.",
    );
  });

  it("refuses a control character and names « contexte »", async () => {
    const result = await refused({ context: `avant ${CANARY}\u0000après` });
    expect(result.text).toBe(
      "Brief refusé : le champ contexte contient un caractère de contrôle. Rien n'a été envoyé.",
    );
  });

  it("refuses a whitespace-only field as empty", async () => {
    const result = await refused({ constraints: " \n\t " });
    expect(result.text).toBe(
      "Brief refusé : le champ contraintes est vide. Rien n'a été envoyé.",
    );
  });

  it("refuses a lone surrogate", async () => {
    const result = await refused({ decisions: `fin ${CANARY} \ud800` });
    expect(result.text).toBe(
      "Brief refusé : le champ décisions contient un caractère Unicode invalide. Rien n'a été envoyé.",
    );
  });

  it("refuses an objective above 2 000 characters", async () => {
    const tooLong = await refused({ objective: "o".repeat(2001) });
    expect(tooLong.text).toBe(
      "Brief refusé : le champ objectif dépasse 2 000 caractères. Rien n'a été envoyé.",
    );
  });

  it("refuses a body above 20 000 code points as a whole", async () => {
    const result = await refused({
      objective: "o".repeat(1000),
      context: "c".repeat(12000),
      decisions: "d".repeat(4000),
      constraints: "k".repeat(3000),
      open_questions: "q",
    });
    expect(result.text).toBe(
      "Brief refusé : l'ensemble dépasse 20 000 caractères. Rien n'a été envoyé.",
    );
  });
});
