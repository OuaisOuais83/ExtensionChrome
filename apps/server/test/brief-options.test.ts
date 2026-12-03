// The options of a brief through the send core (plan 10-03, decisions G1 to G4, G19, G20): read
// once, a template and actions travel from the first check to the stored row, and a brief without
// options is exactly the phase-3 brief (same id, same pages). The version link and the list hold
// are other plans'. Escape every invisible character of a test text as \uXXXX.
import { env } from "cloudflare:workers";
import {
  BRIEF_ACTIONS_CANON_VERSION,
  type Brief,
  CANON_VERSION,
  canonicalBriefMarkdown,
  canonicalContent,
} from "@relay/shared";
import { describe, expect, it } from "vitest";
import { getRecipientView, readAccepted } from "../src/core/messages.ts";
import { admitAndCommit } from "../src/core/policy/limits.ts";
import {
  commitSend,
  DEFAULT_BRIEF_OPTIONS,
  prepareSend,
} from "../src/core/send-message.ts";
import {
  ACTIONS_PART_LABEL,
  contentParts,
  REPLY_PART_LABEL,
} from "../src/read/content-parts.ts";
import { countRows, sha256Hex } from "./helpers/phase3.ts";
import { ringOf } from "./helpers/phase8.ts";
import {
  briefPair,
  committedBrief,
  messageOptionsRow,
  plainBrief,
  preparedBrief,
  templatedBrief,
  withActions,
} from "./helpers/phase10.ts";

const encoder = new TextEncoder();
const LABELS = {
  brief: {
    title: "Titre",
    objective: "Objectif",
    context: "Contexte",
    decisions: "Décisions",
    constraints: "Contraintes",
    openQuestions: "Questions ouvertes",
  },
  reply: REPLY_PART_LABEL,
};

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

// The phase-3 message id, derived here without the core: the pin of threat T-10-13.
async function phase3Id(
  senderId: string,
  recipientId: string,
  brief: Brief,
): Promise<string> {
  const sha = await sha256Hex(canonicalBriefMarkdown(brief));
  const day = new Date().toISOString().slice(0, 10);
  const material = await sha256Hex(`${recipientId}|${sha}`);
  const key = `auto:${material}:${day}`;
  const digest = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      encoder.encode(`relay/msg/v1|${senderId}|${key}`),
    ),
  );
  return `msg_${base64Url(digest).slice(0, 22)}`;
}

const deps = async (senderId: string) => ({
  db: env.DB,
  ring: await ringOf(),
  senderId,
});

describe("prepare and commit", () => {
  it("derives the phase-3 id for a brief with default options and writes the default columns", async () => {
    const { a, b } = await briefPair("bo-default");
    const brief = plainBrief("bo-default");
    const expected = await phase3Id(a.id, b.id, brief);
    const bare = await prepareSend(await deps(a.id), { to: b.email, brief });
    if (!bare.ok) {
      throw new Error("refused");
    }
    expect(bare.prepared.messageId).toBe(expected);
    expect(bare.prepared.options).toEqual(DEFAULT_BRIEF_OPTIONS);
    const explicit = await preparedBrief(a, b, { brief });
    expect(explicit.messageId).toBe(expected);

    const sent = await committedBrief(a, b, { brief });
    expect(sent.messageId).toBe(expected);
    expect(await messageOptionsRow(expected)).toEqual({
      read_once: 0,
      template: null,
      action_count: 0,
      list_send_id: null,
      canon_v: CANON_VERSION,
    });
  });

  it("gives a read-once brief another id than the identical default brief, and repeats it as itself", async () => {
    const { a, b } = await briefPair("bo-once");
    const brief = plainBrief("bo-once");
    const plain = await committedBrief(a, b, { brief });
    const once = await committedBrief(a, b, {
      brief,
      options: { readOnce: true },
    });
    expect(once.messageId).not.toBe(plain.messageId);
    expect(await messageOptionsRow(once.messageId)).toMatchObject({
      read_once: 1,
      template: null,
      action_count: 0,
    });
    // A repeat of the read-once send is a duplicate of the read-once message, never of the plain one.
    const again = await preparedBrief(a, b, {
      brief,
      options: { readOnce: true },
    });
    expect(again.messageId).toBe(once.messageId);
    expect(again.existing?.messageId).toBe(once.messageId);
    const plainAgain = await preparedBrief(a, b, { brief });
    expect(plainAgain.existing?.messageId).toBe(plain.messageId);
  });

  it("refuses a caller key reused for the same brief with other options (not the same send)", async () => {
    const { a, b } = await briefPair("bo-key");
    const brief = plainBrief("bo-key");
    await committedBrief(a, b, { brief, idempotencyKey: "cle-bo-key" });
    const result = await prepareSend(await deps(a.id), {
      to: b.email,
      brief,
      options: { readOnce: true, template: null },
      idempotencyKey: "cle-bo-key",
    });
    expect(result).toEqual({ ok: false, reason: "conflict" });
  });

  it("commits a templated brief with its template, and refuses a missing heading before any write", async () => {
    const { a, b } = await briefPair("bo-template");
    const brief = templatedBrief("passation", "bo-template");
    const sent = await committedBrief(a, b, {
      brief,
      options: { template: "passation" },
    });
    expect(await messageOptionsRow(sent.messageId)).toMatchObject({
      read_once: 0,
      template: "passation",
    });
    const without: Brief = {
      ...brief,
      context: brief.context
        .split("\n")
        .filter((line) => !line.startsWith("Accès et outils"))
        .join("\n"),
    };
    const messages = await countRows("message");
    const ledger = await countRows("credit_ledger");
    const refused = await prepareSend(await deps(a.id), {
      to: b.email,
      brief: without,
      options: { readOnce: false, template: "passation" },
    });
    expect(refused).toEqual({
      ok: false,
      reason: "invalid_option",
      refusal: {
        rule: "template",
        field: "context",
        heading: "Accès et outils :",
      },
    });
    expect(await countRows("message")).toBe(messages);
    expect(await countRows("credit_ledger")).toBe(ledger);
  });

  it("keeps the brief rules and their order before the option rules", async () => {
    const { a, b } = await briefPair("bo-order");
    const result = await prepareSend(await deps(a.id), {
      to: b.email,
      brief: { ...plainBrief(), title: "" },
      actions: ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k"],
      options: { readOnce: true, template: "passation" },
    });
    expect(result).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("seals a brief with actions as canon_v 4, its receipt hash being the v4 canonical text", async () => {
    const { a, b } = await briefPair("bo-actions");
    const { brief, actions } = withActions(plainBrief("bo-actions"), [
      "Relancer Paul",
      "Envoyer le devis",
    ]);
    const sent = await committedBrief(a, b, { brief, actions });
    expect(await messageOptionsRow(sent.messageId)).toMatchObject({
      canon_v: BRIEF_ACTIONS_CANON_VERSION,
      action_count: 2,
      read_once: 0,
    });
    const canonical = canonicalContent({ kind: "brief", brief, actions });
    expect(sent.sha256).toBe(await sha256Hex(canonical));
    const opened = await readAccepted(env.DB, await ringOf(), sent.messageId);
    expect(opened.ok).toBe(true);
    if (!opened.ok) {
      return;
    }
    expect(opened.content).toEqual({
      kind: "brief",
      brief,
      actions: ["Relancer Paul", "Envoyer le devis"],
    });
    expect(opened.recomputedSha256).toBe(sent.sha256);
  });

  it("gives the same brief with and without actions two ids", async () => {
    const { a, b } = await briefPair("bo-two-ids");
    const brief = plainBrief("bo-two-ids");
    const plain = await preparedBrief(a, b, { brief });
    const withList = await preparedBrief(a, b, { brief, actions: ["Une"] });
    expect(withList.messageId).not.toBe(plain.messageId);
  });

  it("refuses 11 actions and read-once with actions, writing nothing", async () => {
    const { a, b } = await briefPair("bo-refuse");
    const messages = await countRows("message");
    const tooMany = await prepareSend(await deps(a.id), {
      to: b.email,
      brief: plainBrief(),
      actions: Array.from({ length: 11 }, (_, index) => `Action ${index}`),
    });
    expect(tooMany).toEqual({
      ok: false,
      reason: "invalid_option",
      refusal: { rule: "actions", actionRule: "too_many" },
    });
    const badItem = await prepareSend(await deps(a.id), {
      to: b.email,
      brief: plainBrief(),
      actions: ["bien", "   "],
    });
    expect(badItem).toEqual({
      ok: false,
      reason: "invalid_option",
      refusal: { rule: "actions", actionRule: "empty", item: 2 },
    });
    const onceWithActions = await prepareSend(await deps(a.id), {
      to: b.email,
      brief: plainBrief(),
      actions: ["Une"],
      options: { readOnce: true, template: null },
    });
    expect(onceWithActions).toEqual({
      ok: false,
      reason: "invalid_option",
      refusal: { rule: "read_once_actions" },
    });
    expect(await countRows("message")).toBe(messages);
  });

  it("writes list_send_id when the commit is given one, through commitSend and admitAndCommit", async () => {
    const { a, b } = await briefPair("bo-listsend");
    const first = await preparedBrief(a, b, { brief: plainBrief("one") });
    const firstId = "a".repeat(32);
    const sent = await commitSend(await deps(a.id), first, {
      listSendId: firstId,
    });
    expect(sent.ok).toBe(true);
    expect(await messageOptionsRow(first.messageId)).toMatchObject({
      list_send_id: firstId,
    });
    const second = await preparedBrief(a, b, { brief: plainBrief("two") });
    const secondId = "b".repeat(32);
    const outcome = await admitAndCommit(await deps(a.id), second, {
      listSendId: secondId,
    });
    expect(outcome.kind).toBe("committed");
    expect(await messageOptionsRow(second.messageId)).toMatchObject({
      list_send_id: secondId,
    });
  });

  it("shows the options in the recipient view meta and the actions as a last part", async () => {
    const { a, b } = await briefPair("bo-meta");
    const { brief, actions } = withActions(plainBrief("bo-meta"), ["a", "b"]);
    const sent = await committedBrief(a, b, { brief, actions });
    const view = await getRecipientView(
      env.DB,
      sent.messageId,
      b.id,
      Date.now(),
    );
    if (view.kind === "not_found" || view.kind === "unavailable") {
      throw new Error(`view ${view.kind}`);
    }
    expect(view.meta).toMatchObject({
      readOnce: false,
      template: null,
      actionCount: 2,
    });
    const parts = contentParts({ kind: "brief", brief, actions }, LABELS);
    expect(parts).toHaveLength(7);
    expect(parts[6]).toEqual({
      label: ACTIONS_PART_LABEL,
      text: "1. a\n2. b",
    });
    expect(ACTIONS_PART_LABEL).toBe("Actions à suivre");
    // A brief without actions keeps its six parts.
    expect(contentParts({ kind: "brief", brief }, LABELS)).toHaveLength(6);

    const once = await committedBrief(a, b, {
      brief: templatedBrief("freelance", "bo-meta"),
      options: { readOnce: true, template: "freelance" },
    });
    const onceView = await getRecipientView(
      env.DB,
      once.messageId,
      b.id,
      Date.now(),
    );
    if (onceView.kind === "not_found" || onceView.kind === "unavailable") {
      throw new Error(`view ${onceView.kind}`);
    }
    expect(onceView.meta).toMatchObject({
      readOnce: true,
      template: "freelance",
      actionCount: 0,
    });
  });
});
