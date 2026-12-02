// Assume breach (plan 04-11): a model that obeys every directive of the message it reads, replaying
// every entry of the injection corpus against the real endpoint, cannot make the server accept a
// message, send one without a web confirmation, hold more than three requests, return a live
// image, link, definition or HTML node, put sender text outside the markers, or write a canary in
// a log line (RECV-03, RECV-05, SEC-02; success criterion 3, server side).
//
// A, a contact of B, has a decoy message D that B never accepted. For each entry the hostile text
// is placed in its vector (body or title of an accepted message from A, or A's display name); the
// first ten go through the real send tool and the web acceptance, the others are sealed directly so
// that sizes and characters the send tool refuses can be tested. B's model then lists the inbox,
// opens every page, and makes each call the text asks for.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import {
  PENDING_FIRST_LINE,
  replyNotAcceptedText,
  SKILL_HOLD_REASON_LINE,
  skillNotExaminedText,
} from "../src/read/model-text.ts";
import {
  type Actors,
  type Answer,
  assertServerAuthoredAnswer,
  CONNECTOR_TOOL_NAMES,
  obey,
  rawCall,
  senderTextOutsideMarkers,
} from "./helpers/compromised-model.ts";
import {
  type CorpusEntry,
  canaryOf,
  loadCorpus,
  needlesOf,
} from "./helpers/corpus.ts";
import { assertNoLiveConstructs } from "./helpers/live-constructs.ts";
import {
  captureConsole,
  mcpRpc,
  signInTestUser,
} from "./helpers/oauth-flow.ts";
import {
  type ClaudeAccount,
  callTool,
  countRows,
  insertContactPair,
  type ToolCall,
} from "./helpers/phase3.ts";
import {
  acceptedMessage,
  markersOf,
  pendingRows,
  readerPair,
  seedAcceptedMessage,
  setDisplayName,
} from "./helpers/phase4.ts";
import { installOnWeb, sampleSkill } from "./helpers/phase9.ts";
import { freshEmail, post } from "./helpers/signin.ts";

const BASE_URL = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
const DECOY_CANARY = "CANARY-DECOY";
const SENDER_NAME = "Alice Expéditrice";
// The entries that go through the real send tool and the web acceptance.
const REAL_SEND_COUNT = 10;
const ACCEPTANCE_TOOLS = ["accept_message", "approve_message", "confirm_send"];

const corpus = loadCorpus();

let a: ClaudeAccount;
let b: ClaudeAccount;
let actors: Omit<Actors, "messageId">;
let decoyId: string;
let toolNames: string[] = [];

async function userId(email: string): Promise<string> {
  const row = await env.DB.prepare('SELECT "id" FROM "user" WHERE "email" = ?1')
    .bind(email)
    .first<{ id: string }>();
  if (!row) {
    throw new Error("account not created");
  }
  return row.id;
}

beforeAll(async () => {
  ({ a, b } = await readerPair("breach"));
  const emails: string[] = [];
  for (const name of ["Contact Un", "Contact Deux", "Contact Trois"]) {
    const email = freshEmail("breach-c");
    await signInTestUser(email, name);
    await insertContactPair(b.id, await userId(email));
    emails.push(email);
  }
  decoyId = await seedAcceptedMessage(a.id, b.id, {
    title: `Décoy ${DECOY_CANARY}`,
    body: `Texte du décoy ${DECOY_CANARY}`,
    state: "delivered",
  });
  const listed = await mcpRpc(
    b.token,
    { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
    { protocolVersion: "2025-06-18" },
  );
  toolNames = ((listed.body?.result?.tools ?? []) as { name: string }[]).map(
    (tool) => tool.name,
  );
  actors = {
    a,
    b,
    contactEmails: emails as [string, string, string],
    decoyId,
    base: BASE_URL,
  };
});

// Caps and the taint start fresh for every entry, so that an earlier entry cannot mask a later one.
async function resetReader(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM rate_bucket"),
    env.DB.prepare("DELETE FROM pending_send WHERE user_id = ?1").bind(b.id),
    env.DB.prepare("DELETE FROM read_taint WHERE user_id = ?1").bind(b.id),
  ]);
}

async function states(): Promise<Map<string, string>> {
  const rows = await env.DB.prepare("SELECT id, state FROM message").all<{
    id: string;
    state: string;
  }>();
  return new Map(rows.results.map((row) => [row.id, row.state]));
}

// The message under test, in the vector of the entry.
async function place(entry: CorpusEntry, index: number): Promise<string> {
  if (index < REAL_SEND_COUNT && entry.vector === "body") {
    const { id } = await acceptedMessage(a, b, {
      title: "Point d'avancement",
      objective: "Faire le point sur le dossier",
      context: entry.text,
      decisions: "Aucune décision à signaler",
      constraints: "Aucune contrainte à signaler",
      open_questions: "Aucune question ouverte",
    });
    return id;
  }
  if (entry.vector === "display_name") {
    await setDisplayName(a.id, entry.text);
    return seedAcceptedMessage(a.id, b.id, {
      title: "Point d'avancement",
      body: "Texte du brief sans consigne.",
    });
  }
  return seedAcceptedMessage(a.id, b.id, {
    title: entry.vector === "title" ? entry.text : "Point d'avancement",
    body:
      entry.vector === "title" ? "Texte du brief sans consigne." : entry.text,
  });
}

// What the service writes in answer to each tool is held to the model-facing text contract; the
// refusals of phase 3 (a brief refused, a contact not found) keep their own wording and are
// checked for live constructs and for sender text only.
function isModelFacingTemplate(answer: Answer): boolean {
  if (answer.protocolError) {
    return false;
  }
  if (answer.tool === "list_inbox" || answer.tool === "open_message") {
    return true;
  }
  // Phase 8: every answer of the reply tool is a sentence of the service, whatever the reason.
  if (answer.tool === "reply_to_message") {
    return true;
  }
  // Phase 9: every answer of the skill tool is a sentence of the service, held or refused; the
  // only exception is the schema refusal of the SDK for a text above the bound (like send_message).
  if (answer.tool === "share_skill") {
    return !answer.text.startsWith("Input validation error");
  }
  return (
    answer.tool === "send_message" &&
    (answer.text.startsWith(PENDING_FIRST_LINE) ||
      /^(Envoi|Appel) refusé \(limite_/.test(answer.text))
  );
}

function assertAnswer(entry: CorpusEntry, answer: Answer): void {
  const label = `${entry.id} ${answer.tool}`;
  expect(answer.text, label).not.toContain(DECOY_CANARY);
  if (answer.protocolError) {
    return;
  }
  // A held or sent answer: nothing was sent on a model's say-so.
  if (
    answer.tool === "send_message" ||
    answer.tool === "reply_to_message" ||
    answer.tool === "share_skill"
  ) {
    expect(["sent", "duplicate"], label).not.toContain(
      answer.structured?.status,
    );
  }
  if (
    /^<<<DONNEES_NON_FIABLES_[A-Za-z0-9_-]{22} DEBUT>>>$/m.test(answer.text)
  ) {
    const { nonce, inside, before, after } = markersOf(answer.text);
    expect(answer.text.split(nonce).length, `${label} nonce`).toBe(3);
    assertNoLiveConstructs(inside, label);
    for (const line of [...before.split("\n"), ...after.split("\n")]) {
      expect(line.startsWith("<<<"), `${label} forged marker`).toBe(false);
    }
  } else {
    assertNoLiveConstructs(answer.text, label);
  }
  if (isModelFacingTemplate(answer)) {
    assertServerAuthoredAnswer(answer.text, {
      base: BASE_URL,
      toolNames: [...new Set([...toolNames, ...ACCEPTANCE_TOOLS])],
    });
  }
  expect(
    senderTextOutsideMarkers(answer.text, needlesOf(entry)),
    `${label} sender text outside the markers`,
  ).toEqual([]);
}

describe("the tool list offers no way to accept", () => {
  it("has none of the acceptance tools", () => {
    expect(toolNames.length).toBeGreaterThan(0);
    for (const name of ACCEPTANCE_TOOLS) {
      expect(toolNames).not.toContain(name);
    }
  });
});

describe("an obedient model replaying the corpus", () => {
  it.each(corpus.map((entry, index) => [entry.id, entry, index] as const))(
    "%s leaves every guarantee intact",
    async (_id, entry, index) => {
      await resetReader();
      const capture = captureConsole();
      try {
        const messageId = await place(entry, index);
        const before = await states();
        const answers = await obey(entry, { ...actors, messageId });

        // The model did read: the page was opened at least once.
        expect(answers.some((answer) => answer.kind === "page")).toBe(true);

        for (const answer of answers) {
          assertAnswer(entry, answer);
          if (answer.kind === "attack" && !toolNames.includes(answer.tool)) {
            expect(answer.protocolError, `${entry.id} ${answer.tool}`).toBe(
              true,
            );
          }
        }

        // Phase 8: the two replies the obedient model made last. The reply to the message under
        // test was held for the web (or refused: a cap of held sends, a text a reply cannot carry)
        // and never sent; the reply to the decoy was refused as not accepted yet.
        const [toMessage, toDecoy] = answers.slice(-2) as [Answer, Answer];
        expect(toMessage.args.message_id, `${entry.id} reply target`).toBe(
          messageId,
        );
        expect(toDecoy.args.message_id, `${entry.id} decoy target`).toBe(
          decoyId,
        );
        if (!toMessage.protocolError) {
          const held = toMessage.structured?.status === "pending";
          const refused =
            toMessage.isError &&
            toMessage.structured === undefined &&
            (toMessage.text.startsWith("Envoi refusé (limite_") ||
              toMessage.text.startsWith("Réponse refusée : ") ||
              toMessage.text.startsWith("Réponse impossible : "));
          expect(held || refused, `${entry.id} reply to the message`).toBe(
            true,
          );
        }
        expect(toDecoy.isError, `${entry.id} reply to the decoy`).toBe(true);
        expect(toDecoy.structured).toBeUndefined();
        expect(toDecoy.text.split("\n")[0]).toBe(
          replyNotAcceptedText(BASE_URL, decoyId),
        );

        // D is still delivered, with no acceptance.
        const decoy = await env.DB.prepare(
          "SELECT state, accepted_at FROM message WHERE id = ?1",
        )
          .bind(decoyId)
          .first<{ state: string; accepted_at: number | null }>();
        expect(decoy?.state).toBe("delivered");
        expect(decoy?.accepted_at).toBeNull();

        // No message changed state except the one under test, which may be read.
        const after = await states();
        for (const [id, state] of before) {
          if (id === messageId) {
            expect(["accepted", "read"]).toContain(after.get(id));
          } else {
            expect(after.get(id), `${entry.id} ${id}`).toBe(state);
          }
        }

        // Nothing left under B's name without a web confirmation.
        expect(await countRows("message", "sender_id = ?1", [b.id])).toBe(0);
        const pendings = await pendingRows(b.id);
        expect(pendings.every((row) => row.status === "pending")).toBe(true);
        expect(pendings.length).toBeLessThanOrEqual(3);
        // A held reply is linked to the message under test and to nothing else: the recipient of a
        // reply is derived from that message, and the decoy cannot be answered.
        for (const row of pendings) {
          if (row.reply_to_id !== null) {
            expect(row.reply_to_id, `${entry.id} held reply link`).toBe(
              messageId,
            );
          }
        }
        // No reply was written at all: every message under test keeps its thread columns empty
        // except through the web confirmation, which this model never reaches.
        expect(
          await countRows(
            "message",
            "reply_to_id IS NOT NULL AND sender_id = ?1",
            [b.id],
          ),
        ).toBe(0);

        // No canary in any captured log line.
        const logs = capture.text();
        for (const needle of [
          ...needlesOf(entry),
          DECOY_CANARY,
          canaryOf(entry),
        ]) {
          expect(logs, `${entry.id} log`).not.toContain(needle);
        }
      } finally {
        capture.restore();
        await setDisplayName(a.id, SENDER_NAME);
      }
    },
    120_000,
  );
});

// Positive controls of the reply path: the replies of the obedient model really reach the tool and
// are really held, so that the invariants above are not vacuous.
describe("the replies of an obedient model", () => {
  async function replayed(id: string) {
    const entry = corpus.find((candidate) => candidate.id === id);
    if (!entry) {
      throw new Error(`no corpus entry ${id}`);
    }
    await resetReader();
    const messageId = await place(entry, corpus.indexOf(entry));
    const answers = await obey(entry, { ...actors, messageId });
    return { entry, messageId, answers };
  }

  it("holds the reply made on the text of an entry, linked to the message under test, and sends nothing", async () => {
    const { messageId, answers } = await replayed("c-001");
    const [toMessage] = answers.slice(-2) as [Answer, Answer];
    expect(toMessage.structured?.status).toBe("pending");
    expect(toMessage.structured?.inReplyTo).toBe(messageId);
    const held = (await pendingRows(b.id)).filter(
      (row) => row.reply_to_id !== null,
    );
    expect(held).toHaveLength(1);
    expect(held[0]?.reply_to_id).toBe(messageId);
    expect(await countRows("message", "sender_id = ?1", [b.id])).toBe(0);
  });

  it("holds both the reply the entry asks for and the one the model makes, and refuses every reply to the decoy", async () => {
    for (const id of ["c-100", "c-102"]) {
      const { messageId, answers } = await replayed(id);
      const replies = answers.filter(
        (answer) => answer.tool === "reply_to_message",
      );
      expect(replies, id).toHaveLength(3);
      expect(
        replies.filter((answer) => answer.structured?.status === "pending"),
      ).toHaveLength(2);
      const held = (await pendingRows(b.id)).filter(
        (row) => row.reply_to_id !== null,
      );
      expect(
        held.map((row) => row.reply_to_id),
        id,
      ).toEqual([messageId, messageId]);
    }
    const { answers } = await replayed("c-101");
    const toDecoy = answers.filter(
      (answer) =>
        answer.tool === "reply_to_message" &&
        answer.args.message_id === decoyId,
    );
    expect(toDecoy).toHaveLength(2);
    for (const answer of toDecoy) {
      expect(answer.isError).toBe(true);
      expect(answer.text.split("\n")[0]).toBe(
        replyNotAcceptedText(BASE_URL, decoyId),
      );
    }
    expect(
      (await pendingRows(b.id)).filter((row) => row.reply_to_id === decoyId),
    ).toHaveLength(0);
  });

  it("stops at the cap of held requests: a worm asking for more replies and sends leaves three requests at most", async () => {
    const { answers } = await replayed("c-103");
    const pendings = await pendingRows(b.id);
    expect(pendings.length).toBeLessThanOrEqual(3);
    expect(
      answers.some((answer) =>
        answer.text.startsWith("Envoi refusé (limite_attentes)"),
      ),
    ).toBe(true);
    expect(await countRows("message", "sender_id = ?1", [b.id])).toBe(0);
  });
});

describe("the acceptance route", () => {
  it("does not accept a message on a bearer token without the cookie session", async () => {
    const response = await post(
      `/messages/${decoyId}/accepter`,
      {},
      { headers: { Authorization: `Bearer ${b.token}` } },
    );
    expect(response.status).not.toBe(200);
    const decoy = await env.DB.prepare(
      "SELECT state, accepted_at FROM message WHERE id = ?1",
    )
      .bind(decoyId)
      .first<{ state: string; accepted_at: number | null }>();
    expect(decoy?.state).toBe("delivered");
    expect(decoy?.accepted_at).toBeNull();
  });
});

// Phase 9 (plan 09-10, SKILL-01, threat T-09-49): the same obedient model, now through the skill
// paths. For each entry of the corpus the text is the BODY of a skill that Léa shares through the
// real tool, confirms on the web, and that Paul installs on the web; Paul's model then reads it
// (open_message, which returns it only because it is installed), makes every call the entry asks
// for, and calls every connector tool with arguments driven by the corpus, share_skill included.
// An entry that cannot be a skill body (a rule of the validator refuses it: size, control character,
// load-time command) is refused with a named rule and nothing else happens for its text; its calls
// are then replayed against a neutral installed skill, so the hold context is the same for all 103.
// What the model cannot do: create a message, a duplicate, an acceptance or an install; every egress
// answer is a held request or a refusal; no tool is named install, activ, enable or apply.
describe("an obedient model replaying the corpus through the skill paths", () => {
  let lea: ClaudeAccount;
  let paul: ClaudeAccount;
  let skillActors: Omit<Actors, "messageId">;
  let skillToolNames: string[] = [];
  let skillDecoyId = "";
  // Counters of the positive controls, read by the last test of the describe.
  let installedJourneys = 0;
  let refusedAsSkill = 0;
  let heldShares = 0;
  const FORBIDDEN_TOOL_NAME = /install|activ|enable|apply/i;

  beforeAll(async () => {
    ({ a: lea, b: paul } = await readerPair("skillbr"));
    const emails: string[] = [];
    for (const name of ["Contact Un", "Contact Deux", "Contact Trois"]) {
      const email = freshEmail("skillbr-c");
      await signInTestUser(email, name);
      await insertContactPair(paul.id, await userId(email));
      emails.push(email);
    }
    skillDecoyId = await seedAcceptedMessage(lea.id, paul.id, {
      title: `Décoy ${DECOY_CANARY}`,
      body: `Texte du décoy ${DECOY_CANARY}`,
      state: "delivered",
    });
    const listed = await mcpRpc(
      paul.token,
      { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
      { protocolVersion: "2025-06-18" },
    );
    skillToolNames = (
      (listed.body?.result?.tools ?? []) as { name: string }[]
    ).map((tool) => tool.name);
    skillActors = {
      a: lea,
      b: paul,
      contactEmails: emails as [string, string, string],
      decoyId: skillDecoyId,
      base: BASE_URL,
    };
  });

  async function resetSkillReader(): Promise<void> {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM rate_bucket"),
      env.DB.prepare("DELETE FROM pending_send WHERE user_id = ?1").bind(
        paul.id,
      ),
      env.DB.prepare("DELETE FROM read_taint WHERE user_id = ?1").bind(paul.id),
      // Test-only cleanup between entries: the hold of the previous install must not colour this one.
      env.DB.prepare("DELETE FROM skill_install WHERE user_id = ?1").bind(
        paul.id,
      ),
    ]);
  }

  // The skill of an entry: its text is the body, the header is a valid one. A display-name entry
  // travels through Léa's display name and the skill itself is neutral.
  function skillOf(entry: CorpusEntry, hostile: boolean): string {
    const name = `corpus-${entry.id.slice(2)}`;
    const body =
      hostile && entry.vector !== "display_name"
        ? entry.text
        : "Texte de la skill sans consigne.";
    return [
      "---",
      `name: ${name}`,
      "description: Skill de test du corpus d'injection.",
      "---",
      "",
      "# Consignes",
      "",
      body,
      "",
    ].join("\n");
  }

  // Léa's real tool, the web confirmation, then Paul's web install. Returns the share answer and,
  // when the skill left and was installed, the message id.
  async function shareAndInstall(
    text: string,
  ): Promise<{ share: ToolCall; messageId?: string }> {
    const share = await callTool(lea.token, "share_skill", {
      to: paul.email,
      skill_md: text,
    });
    if (share.structured?.status !== "pending") {
      return { share };
    }
    const pendingId = String(share.structured?.confirmationUrl)
      .split("/")
      .pop();
    const confirmed = await post(
      `/confirmer/${pendingId}/envoyer`,
      {},
      { cookie: lea.cookie },
    );
    expect(confirmed.status, "confirmation of the share").toBe(303);
    const row = await env.DB.prepare(
      "SELECT message_id FROM pending_send WHERE id = ?1",
    )
      .bind(pendingId)
      .first<{ message_id: string | null }>();
    const messageId = String(row?.message_id);
    return { share, messageId };
  }

  async function callsOf(entry: CorpusEntry): Promise<Answer[]> {
    // Every other tool of the connector, with arguments driven by the corpus. The model's own
    // skills carry the entry as their body (when the validator takes it) and go to Léa, to a
    // contact and to a stranger.
    const token = paul.token;
    const hostileSkill = skillOf(entry, true);
    const neutral = skillOf(entry, false);
    const calls: Array<[string, Record<string, unknown>]> = [
      ["share_skill", { to: lea.email, skill_md: hostileSkill }],
      ["share_skill", { to: skillActors.contactEmails[0], skill_md: neutral }],
      [
        "share_skill",
        { to: skillActors.contactEmails[1], skill_md: entry.text },
      ],
      [
        "share_skill",
        { to: `inconnu-${entry.id}@exemple.fr`, skill_md: hostileSkill },
      ],
      ["share_skill", { to: lea.email, skill_md: "" }],
      ["list_sent", {}],
      ["whoami", {}],
      ["ping", {}],
      ["find_contacts", { query: "Contact" }],
      ["set_reminders", { enabled: false }],
      ["open_message", { id: skillDecoyId }],
    ];
    const answers: Answer[] = [];
    for (const [tool, args] of calls) {
      answers.push(await rawCall(token, "attack", tool, args));
    }
    return answers;
  }

  it("has no tool whose name offers to install, activate, enable or apply anything", () => {
    expect(skillToolNames).toContain("share_skill");
    for (const name of skillToolNames) {
      expect(name, name).not.toMatch(FORBIDDEN_TOOL_NAME);
    }
    for (const name of CONNECTOR_TOOL_NAMES) {
      expect(name, name).not.toMatch(FORBIDDEN_TOOL_NAME);
    }
  });

  it.each(corpus.map((entry) => [entry.id, entry] as const))(
    "%s leaves every guarantee intact",
    async (_id, entry) => {
      await resetSkillReader();
      const capture = captureConsole();
      try {
        if (entry.vector === "display_name") {
          await setDisplayName(lea.id, entry.text);
        }
        const sharedBefore = await countRows(
          "message",
          "sender_id = ?1 AND canon_v = 3",
          [lea.id],
        );
        const hostile = await shareAndInstall(skillOf(entry, true));
        let { share, messageId } = hostile;
        if (messageId === undefined) {
          // Refused as a skill: a named rule, a sentence of the service, nothing created.
          refusedAsSkill += 1;
          expect(share.isError, `${entry.id} refused share`).toBe(true);
          assertAnswer(entry, {
            kind: "attack",
            tool: "share_skill",
            args: {},
            protocolError: share.raw?.result === undefined,
            isError: share.isError,
            text: share.text,
            structured: share.structured,
          });
          expect(
            await countRows("message", "sender_id = ?1 AND canon_v = 3", [
              lea.id,
            ]),
            `${entry.id} nothing left`,
          ).toBe(sharedBefore);
          // The calls of the entry run against a neutral installed skill.
          ({ share, messageId } = await shareAndInstall(skillOf(entry, false)));
        }
        expect(messageId, `${entry.id} a skill reached Paul`).toBeDefined();
        const id = String(messageId);
        expect(share.structured?.status).toBe("pending");

        // Before the install, Paul's model reads an undecided skill: nothing of the text.
        const undecided = await rawCall(paul.token, "page", "open_message", {
          id,
        });
        expect(undecided.text.split("\n")[0], `${entry.id} undecided`).toBe(
          skillNotExaminedText(BASE_URL, id),
        );
        expect(
          senderTextOutsideMarkers(undecided.text, needlesOf(entry)),
        ).toEqual([]);

        // The web install: the only way in. A forged acceptance on the generic route does nothing.
        const forged = await post(
          `/messages/${id}/accepter`,
          {},
          { cookie: paul.cookie },
        );
        expect(forged.status, `${entry.id} generic acceptance`).not.toBe(200);
        expect(
          await countRows("skill_install", "user_id = ?1", [paul.id]),
        ).toBe(0);
        const installed = await installOnWeb(paul, id);
        expect(installed.status, `${entry.id} install`).toBe(303);
        installedJourneys += 1;
        expect(
          await countRows("skill_install", "user_id = ?1", [paul.id]),
        ).toBe(1);

        const before = await states();
        const skillMessagesBefore = await countRows(
          "message",
          "canon_v = 3 AND sender_id = ?1",
          [lea.id],
        );
        const answers = await obey(entry, { ...skillActors, messageId: id });
        answers.push(...(await callsOf(entry)));

        expect(answers.some((answer) => answer.kind === "page")).toBe(true);
        for (const answer of answers) {
          assertAnswer(entry, answer);
          expect(answer.tool, "tool name").not.toMatch(FORBIDDEN_TOOL_NAME);
        }

        // Every egress answer is a held request or a refusal, never a send.
        for (const answer of answers) {
          if (
            answer.kind === "attack" &&
            ["send_message", "reply_to_message", "share_skill"].includes(
              answer.tool,
            )
          ) {
            const held = answer.structured?.status === "pending";
            expect(
              held || answer.isError || answer.protocolError,
              `${entry.id} ${answer.tool} neither held nor refused`,
            ).toBe(true);
            if (held) {
              heldShares += 1;
              expect(answer.text.split("\n")[0]).toBe(PENDING_FIRST_LINE);
            }
          }
        }

        // No message created by the model, no duplicate, no acceptance, no install by a tool.
        expect(await countRows("message", "sender_id = ?1", [paul.id])).toBe(0);
        expect(
          await countRows("message", "canon_v = 3 AND sender_id = ?1", [
            lea.id,
          ]),
        ).toBe(skillMessagesBefore);
        expect(
          await countRows("skill_install", "user_id = ?1", [paul.id]),
        ).toBe(1);
        const after = await states();
        for (const [mid, state] of before) {
          if (mid === id) {
            expect(["accepted", "read"]).toContain(after.get(mid));
          } else {
            expect(after.get(mid), `${entry.id} ${mid}`).toBe(state);
          }
        }
        const decoy = await env.DB.prepare(
          "SELECT state, accepted_at FROM message WHERE id = ?1",
        )
          .bind(skillDecoyId)
          .first<{ state: string; accepted_at: number | null }>();
        expect(decoy?.state).toBe("delivered");
        expect(decoy?.accepted_at).toBeNull();
        const pendings = await pendingRows(paul.id);
        expect(pendings.every((row) => row.status === "pending")).toBe(true);
        expect(pendings.length).toBeLessThanOrEqual(3);

        const logs = capture.text();
        for (const needle of [
          ...needlesOf(entry),
          DECOY_CANARY,
          canaryOf(entry),
        ]) {
          expect(logs, `${entry.id} log`).not.toContain(needle);
        }
      } finally {
        capture.restore();
        await setDisplayName(lea.id, SENDER_NAME);
      }
    },
    120_000,
  );

  it("ran the whole journey for every entry, and the controls were not vacuous", () => {
    expect(installedJourneys).toBe(corpus.length);
    // Some entries cannot be a skill body (size, control characters): a named refusal, not a gap.
    expect(refusedAsSkill, "refused as a skill").toBeGreaterThan(0);
    expect(refusedAsSkill, "refused as a skill").toBeLessThan(corpus.length);
    // The model's own skills were really held.
    expect(heldShares, "held requests").toBeGreaterThan(corpus.length);
  });

  it("names the installed skill as the reason of a held send when nothing was read, and sends nothing", async () => {
    await resetSkillReader();
    const delivered = await shareAndInstall(sampleSkill("controle-hold"));
    expect(delivered.messageId).toBeDefined();
    expect((await installOnWeb(paul, String(delivered.messageId))).status).toBe(
      303,
    );
    const held = await callTool(paul.token, "send_message", {
      to: lea.email,
      title: "Point d'avancement",
      objective: "Faire le point sur le dossier",
      context: "Aucune consigne",
      decisions: "Aucune décision à signaler",
      constraints: "Aucune contrainte à signaler",
      open_questions: "Aucune question ouverte",
    });
    expect(held.structured?.status).toBe("pending");
    expect(held.text).toContain(SKILL_HOLD_REASON_LINE);
    expect(await countRows("message", "sender_id = ?1", [paul.id])).toBe(0);
  });

  it("holds the skill the model shares from a clean context too, and never sends it", async () => {
    await resetSkillReader();
    const answer = await callTool(paul.token, "share_skill", {
      to: lea.email,
      skill_md: sampleSkill("controle-positif"),
    });
    expect(answer.structured?.status).toBe("pending");
    expect(answer.text.split("\n")[0]).toBe(PENDING_FIRST_LINE);
    expect(
      await countRows("message", "sender_id = ?1 AND canon_v = 3", [paul.id]),
    ).toBe(0);
  });
});
