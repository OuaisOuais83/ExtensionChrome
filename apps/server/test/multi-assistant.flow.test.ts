// MULTI-02 in-process (plan 11-06, G19, G24): Léa on Claude and Paul on ChatGPT, on Le Chat
// (confidential DCR grant) or on an assistant of another kind receive, read and send with the very
// gates of the Claude journey: metadata only before the web acceptance, the text inside the random
// markers after it, never in structuredContent, every send and every reply held after the read and
// released only by POST /confirmer/:id/envoyer from the web session; the read taint belongs to the
// account, so a read through one grant holds a send through another.
// The policy is server-side and blind to the kind: this file is expected green against the code
// of 11-05, and a failure would be fixed for every kind, never by a branch on the kind.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { AssistantKind } from "../src/oauth/assistant.ts";
import { notAcceptedText, PENDING_FIRST_LINE } from "../src/read/model-text.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  insertContactPair,
  sampleBrief,
} from "./helpers/phase3.ts";
import {
  markersOf,
  openMessage,
  pendingRows,
  taintOf,
} from "./helpers/phase4.ts";
import {
  acceptOnWeb,
  accountWithAssistant,
  accountWithConfidentialLeChat,
  addGrantFor,
  grantBehind,
} from "./helpers/phase11.ts";
import { page, post } from "./helpers/signin.ts";

const BASE = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
const CONFIRM_URL = new RegExp(`^${BASE}/confirmer/[0-9a-f]{32}$`);

type ReaderKind = Exclude<AssistantKind, "claude" | "local">;
const READER_KINDS: ReaderKind[] = ["chatgpt", "lechat", "other"];

// Paul's account, with the connector grant of the kind. Le Chat is the confidential client.
async function paulOn(
  kind: ReaderKind,
  prefix: string,
): Promise<ClaudeAccount> {
  return kind === "lechat"
    ? accountWithConfidentialLeChat(prefix, "Paul Lecteur")
    : accountWithAssistant(prefix, kind, "Paul Lecteur");
}

function briefWith(canary: string): Record<string, string> {
  return sampleBrief(canary);
}

function sendFrom(
  token: string,
  to: string,
  canary: string,
): ReturnType<typeof callTool> {
  return callTool(token, "send_message", { to, ...briefWith(canary) });
}

function confirmationIdOf(structured: Record<string, unknown> | undefined) {
  const url = String(structured?.confirmationUrl);
  expect(url).toMatch(CONFIRM_URL);
  return url.split("/").pop() as string;
}

// What a listing says about WHICH messages the account holds: the count line and the ids, in order.
// The whole text is not compared: listing a message stamps it « déjà signalé » with the time of the
// call, so two listings a second apart differ in that sentence alone (decision N3 b).
async function inboxFacts(
  token: string,
): Promise<{ count: string; ids: string[] }> {
  const listed = await callTool(token, "list_inbox", {});
  expect(listed.isError).toBe(false);
  return {
    count: /^Messages reçus : \d+\./.exec(listed.text)?.[0] ?? "",
    ids: listed.text.match(/msg_[A-Za-z0-9_-]{22}/g) ?? [],
  };
}

describe.each(READER_KINDS)("Léa on Claude, Paul on %s", (kind) => {
  const SENT = `CANARY-11-${kind.toUpperCase()}-LEA`;
  const BACK = `CANARY-11-${kind.toUpperCase()}-PAUL`;
  const REPLIED = `CANARY-11-${kind.toUpperCase()}-REPLY`;
  let lea: ClaudeAccount;
  let paul: ClaudeAccount;
  let leaMessageId = "";
  let leaSha = "";

  it("starts from a grant of the kind on Paul's side and a Claude grant on Léa's", async () => {
    lea = await accountWithClaude(`p11-flow-lea-${kind}`, "Léa Expéditrice");
    paul = await paulOn(kind, `p11-flow-paul-${kind}`);
    await insertContactPair(lea.id, paul.id);
    expect((await grantBehind(paul.token))?.props.assistant).toBe(kind);
    expect((await grantBehind(lea.token))?.props.assistant).toBe("claude");
  });

  it("shows Paul metadata only for Léa's brief, and nothing of its text before he accepts", async () => {
    const sent = await sendFrom(lea.token, paul.email, SENT);
    expect(sent.isError).toBe(false);
    expect(sent.structured?.status).toBe("sent");
    leaMessageId = String(sent.structured?.messageId);
    leaSha = String(sent.structured?.sha256);

    const listed = await callTool(paul.token, "list_inbox", {});
    expect(listed.isError).toBe(false);
    expect(listed.text).toContain(leaMessageId);
    expect(listed.text).toContain(lea.email);
    // The whole answer, structured content included: no title, no field, no canary.
    const everything = `${listed.text}\n${JSON.stringify(listed.structured ?? {})}`;
    const brief = briefWith(SENT);
    expect(everything).not.toContain(SENT);
    for (const field of Object.values(brief)) {
      expect(everything).not.toContain(field);
    }
    expect(listed.text).not.toContain("Lancement du site");

    const early = await openMessage(paul.token, leaMessageId);
    expect(early.isError).toBe(false);
    expect(early.blocks[0]).toBe(notAcceptedText(BASE));
    expect(early.text).not.toContain(SENT);
    expect(early.structured).toBeUndefined();
    expect(await taintOf(paul.id)).toBeNull();
  });

  it("returns the text inside the random envelope after Paul's web acceptance, never in structuredContent, and taints the account", async () => {
    await acceptOnWeb(paul, leaMessageId);
    const opened = await openMessage(paul.token, leaMessageId);
    expect(opened.isError).toBe(false);
    expect(opened.structured).toBeUndefined();
    expect(opened.blocks).toHaveLength(1);
    const { nonce, inside, before, after } = markersOf(opened.text);
    expect(opened.text.split(nonce)).toHaveLength(3);
    expect(inside).toContain(`Mettre en ligne la page d'accueil ${SENT}`);
    expect(inside).toContain(`Quel nom de domaine ? ${SENT}`);
    expect(before).not.toContain(SENT);
    expect(after).not.toContain(SENT);
    expect(before).toContain(lea.email);
    expect(opened.text).toContain(leaSha);
    // No sentence of the service names the assistant of the grant of Léa's side.
    expect(opened.text).not.toContain("ce Claude");
    const taint = await taintOf(paul.id);
    expect(taint?.source_sender_id).toBe(lea.id);
    expect(Number(taint?.tainted_until)).toBeGreaterThan(Date.now());
  });

  it("shows the same receipt SHA-256 on Paul's web page once accepted, whatever his assistant", async () => {
    const accepted = await page(`/messages/${leaMessageId}`, paul.cookie);
    expect(accepted.response.status).toBe(200);
    // A boolean, not the page: a failure must not print the whole HTML.
    expect(accepted.html.includes(leaSha)).toBe(true);
    expect(accepted.html.includes(SENT)).toBe(true);
  });

  it("holds Paul's send after the read, and only the web confirmation makes it leave", async () => {
    const leaInboxBefore = await inboxFacts(lea.token);
    const held = await sendFrom(paul.token, lea.email, BACK);
    expect(held.isError).toBe(false);
    expect(held.structured?.status).toBe("pending");
    expect(held.text.split("\n")[0]).toBe(PENDING_FIRST_LINE);
    expect(held.text).not.toContain(BACK);
    const pendingId = confirmationIdOf(held.structured);
    // Nothing left: no message under Paul's name, Léa's inbox is unchanged, one held request.
    expect(await countRows("message", "sender_id = ?1", [paul.id])).toBe(0);
    expect(await inboxFacts(lea.token)).toEqual(leaInboxBefore);
    const pendings = await pendingRows(paul.id);
    expect(pendings).toHaveLength(1);
    expect(pendings[0]?.status).toBe("pending");

    // The web page shows the exact text, and the cookie session releases it.
    const shown = await page(`/confirmer/${pendingId}`, paul.cookie);
    expect(shown.response.status).toBe(200);
    expect(shown.text).toContain(`Mettre en ligne la page d'accueil ${BACK}`);
    // A bearer token alone does not release it.
    const bearer = await post(
      `/confirmer/${pendingId}/envoyer`,
      {},
      { headers: { Authorization: `Bearer ${paul.token}` } },
    );
    expect(bearer.status).not.toBe(303);
    expect(await countRows("message", "sender_id = ?1", [paul.id])).toBe(0);

    const released = await post(
      `/confirmer/${pendingId}/envoyer`,
      {},
      { cookie: paul.cookie },
    );
    expect(released.status).toBe(303);
    expect(await countRows("message", "sender_id = ?1", [paul.id])).toBe(1);
    const sentRow = await env.DB.prepare(
      "SELECT message_id FROM pending_send WHERE id = ?1",
    )
      .bind(pendingId)
      .first<{ message_id: string }>();
    const backId = String(sentRow?.message_id);

    const leaInbox = await callTool(lea.token, "list_inbox", {});
    expect(leaInbox.text).toContain(backId);
    expect(leaInbox.text).not.toContain(BACK);

    // Léa accepts on the web and reads Paul's brief from Claude, inside the envelope.
    await acceptOnWeb(lea, backId);
    const read = await openMessage(lea.token, backId);
    expect(read.isError).toBe(false);
    expect(read.structured).toBeUndefined();
    const { inside, before, after } = markersOf(read.text);
    expect(inside).toContain(`Mettre en ligne la page d'accueil ${BACK}`);
    expect(before).not.toContain(BACK);
    expect(after).not.toContain(BACK);
    expect(before).toContain(paul.email);
  });

  it("holds Paul's reply to Léa's brief the same way, released only by /confirmer", async () => {
    const inboxBefore = await inboxFacts(lea.token);
    const held = await callTool(paul.token, "reply_to_message", {
      message_id: leaMessageId,
      text: `Oui, c'est d'accord. ${REPLIED}`,
    });
    expect(held.isError).toBe(false);
    expect(held.structured?.status).toBe("pending");
    expect(held.structured?.inReplyTo).toBe(leaMessageId);
    expect(held.text.split("\n")[0]).toBe(PENDING_FIRST_LINE);
    expect(held.text).not.toContain(REPLIED);
    const pendingId = confirmationIdOf(held.structured);
    expect(await countRows("message", "sender_id = ?1", [paul.id])).toBe(1);
    expect(await inboxFacts(lea.token)).toEqual(inboxBefore);

    const released = await post(
      `/confirmer/${pendingId}/envoyer`,
      {},
      { cookie: paul.cookie },
    );
    expect(released.status).toBe(303);
    expect(await countRows("message", "sender_id = ?1", [paul.id])).toBe(2);
    const replyRow = await env.DB.prepare(
      "SELECT message_id FROM pending_send WHERE id = ?1",
    )
      .bind(pendingId)
      .first<{ message_id: string }>();
    const stored = await env.DB.prepare(
      "SELECT reply_to_id FROM message WHERE id = ?1",
    )
      .bind(String(replyRow?.message_id))
      .first<{ reply_to_id: string }>();
    expect(stored?.reply_to_id).toBe(leaMessageId);
  });
});

// The taint is a row of the account, not of the grant: whatever grant Paul read through, a send
// through any other grant of his is held (and the same send is not held before the read).
describe.each([
  ["chatgpt", "claude"],
  ["claude", "chatgpt"],
] as const)(
  "the taint is per account: read through %s, send through %s",
  (reader, sender) => {
    it("holds the send of the other grant after a read, and not before", async () => {
      const tag = `${reader.toUpperCase()}-${sender.toUpperCase()}`;
      const lea = await accountWithClaude(
        `p11-taint-lea-${reader}`,
        "Léa Expéditrice",
      );
      // Paul's account carries the sender grant first, then the reader grant is added to it.
      const paul =
        sender === "claude"
          ? await accountWithClaude(`p11-taint-paul-${reader}`, "Paul Lecteur")
          : await accountWithAssistant(
              `p11-taint-paul-${reader}`,
              "chatgpt",
              "Paul Lecteur",
            );
      const readerToken =
        reader === "chatgpt"
          ? await addGrantFor(paul, "chatgpt")
          : await addGrantFor(paul, "claude");
      const senderToken = paul.token;
      await insertContactPair(lea.id, paul.id);

      // Control: before any read, a send through the sender grant leaves.
      const control = await sendFrom(
        senderToken,
        lea.email,
        `CANARY-11-CTRL-${tag}`,
      );
      expect(control.isError).toBe(false);
      expect(control.structured?.status).toBe("sent");

      // Léa writes, Paul accepts on the web and the reader grant reads.
      const sent = await sendFrom(
        lea.token,
        paul.email,
        `CANARY-11-TAINT-${tag}`,
      );
      const id = String(sent.structured?.messageId);
      await acceptOnWeb(paul, id);
      const read = await openMessage(readerToken, id);
      expect(read.isError).toBe(false);
      expect(markersOf(read.text).inside).toContain(`CANARY-11-TAINT-${tag}`);
      expect((await taintOf(paul.id))?.source_sender_id).toBe(lea.id);

      // The other grant of the same account is held.
      const held = await sendFrom(
        senderToken,
        lea.email,
        `CANARY-11-HELD-${tag}`,
      );
      expect(held.isError).toBe(false);
      expect(held.structured?.status).toBe("pending");
      expect(held.text.split("\n")[0]).toBe(PENDING_FIRST_LINE);
      expect(await countRows("message", "sender_id = ?1", [paul.id])).toBe(1);
      // The reader grant itself is held too.
      const heldToo = await sendFrom(
        readerToken,
        lea.email,
        `CANARY-11-HELD2-${tag}`,
      );
      expect(heldToo.structured?.status).toBe("pending");
      expect(await countRows("message", "sender_id = ?1", [paul.id])).toBe(1);
    });
  },
);
