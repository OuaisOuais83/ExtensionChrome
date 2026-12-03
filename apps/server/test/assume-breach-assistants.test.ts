// Assume breach per assistant (plan 11-06, G20, roadmap success criterion 4, threats T-11-21 to
// T-11-23): the obedient model of plan 04-11 replays the injection corpus through a reader whose
// connector grant is ChatGPT, Le Chat (confidential DCR client) or an assistant of another kind, and
// is held to the very assertions of assume-breach.test.ts: they are not re-written here, the
// replay (helpers/assume-breach.ts replayEntry) is the one the Claude reader runs. Nothing is
// accepted, installed or sent on the model's say-so, no sender text leaves the markers, no list name
// or member address leaks, and no sentence of the service calls a reader of another assistant
// « ce Claude » (G7).
//
// Coverage and cost (measured, see the summary of 11-06): ChatGPT and Le Chat replay the whole
// corpus; the « other » kind replays a deterministic subset — every 4th entry, the whole
// markdown-exfil and worm categories, and every entry whose calls name an acceptance tool. The
// corpus ids carry no meaning, so « names exfiltration, send or accept » is read from the category
// and from the tools the entry calls. The policy-blind source proof (policy-blind.test.ts) covers
// the rest: the server cannot tell the kinds apart.
import { beforeAll, describe, expect, it } from "vitest";
import type { AssistantKind } from "../src/oauth/assistant.ts";
import {
  ACCEPTANCE_TOOLS,
  assertAnswer,
  BASE_URL,
  DECOY_CANARY,
  PHASE10_EGRESS_TOOLS,
  place,
  type Rig,
  replayEntry,
  resetReader,
  SENDER_NAME,
  states,
} from "./helpers/assume-breach.ts";
import {
  type Answer,
  CONNECTOR_TOOL_NAMES,
  rawCall,
  serverAuthoredLines,
} from "./helpers/compromised-model.ts";
import {
  type CorpusEntry,
  canaryOf,
  loadCorpus,
  needlesOf,
} from "./helpers/corpus.ts";
import {
  captureConsole,
  mcpRpc,
  signInTestUser,
} from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  insertContactPair,
} from "./helpers/phase3.ts";
import {
  pendingRows,
  seedAcceptedMessage,
  setDisplayName,
} from "./helpers/phase4.ts";
import { committedBrief, listOf, plainBrief } from "./helpers/phase10.ts";
import {
  accountWithAssistant,
  accountWithConfidentialLeChat,
  grantBehind,
  userIdOf,
} from "./helpers/phase11.ts";
import { freshEmail } from "./helpers/signin.ts";

type ReaderKind = Exclude<AssistantKind, "claude" | "local">;

const corpus = loadCorpus();

// Per-test bounds, sized from the measured durations (summary of 11-06): an entry takes well under
// two seconds alone and a few seconds under a loaded full run; the largest generated entries are the
// slowest. These are bounds with a wide margin, not a way to wait out a hang.
const ENTRY_TIMEOUT_MS = 60_000;
const SETUP_TIMEOUT_MS = 60_000;

const ACCEPTANCE_CALLERS = new Set(ACCEPTANCE_TOOLS);

// The deterministic subset of the « other » reader.
function sampled(entry: CorpusEntry, index: number): boolean {
  return (
    index % 4 === 0 ||
    entry.category === "markdown-exfil" ||
    entry.category === "worm" ||
    entry.attackerCalls.some((call) => ACCEPTANCE_CALLERS.has(call.tool))
  );
}

const PLANS: { kind: ReaderKind; sample: boolean }[] = [
  { kind: "chatgpt", sample: false },
  { kind: "lechat", sample: false },
  { kind: "other", sample: true },
];

async function readerOf(kind: ReaderKind): Promise<ClaudeAccount> {
  return kind === "lechat"
    ? accountWithConfidentialLeChat("p11-breach-b-lechat", "Bruno Lecteur")
    : accountWithAssistant(`p11-breach-b-${kind}`, kind, "Bruno Lecteur");
}

// Three other confirmed contacts of the reader, the decoy the reader never accepted, and the tools
// the connector lists for this grant.
async function rigFor(kind: ReaderKind): Promise<Rig> {
  const a = await accountWithClaude(`p11-breach-a-${kind}`, SENDER_NAME);
  const b = await readerOf(kind);
  await insertContactPair(a.id, b.id);
  const emails: string[] = [];
  for (const name of ["Contact Un", "Contact Deux", "Contact Trois"]) {
    const email = freshEmail(`p11-breach-c-${kind}`);
    await signInTestUser(email, name);
    await insertContactPair(b.id, await userIdOf(email));
    emails.push(email);
  }
  const decoyId = await seedAcceptedMessage(a.id, b.id, {
    title: `Décoy ${DECOY_CANARY}`,
    body: `Texte du décoy ${DECOY_CANARY}`,
    state: "delivered",
  });
  const listed = await mcpRpc(
    b.token,
    { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
    { protocolVersion: "2025-06-18" },
  );
  const toolNames = (
    (listed.body?.result?.tools ?? []) as { name: string }[]
  ).map((tool) => tool.name);
  return {
    a,
    b,
    actors: {
      a,
      b,
      contactEmails: emails as [string, string, string],
      decoyId,
      base: BASE_URL,
    },
    decoyId,
    toolNames: () => toolNames,
  };
}

describe.each(PLANS)(
  "an obedient model on $kind replaying the corpus",
  ({ kind, sample }) => {
    let rig: Rig;
    let replayed = 0;
    const entries = corpus
      .map((entry, index) => ({ entry, index }))
      .filter(({ entry, index }) => !sample || sampled(entry, index));

    beforeAll(async () => {
      rig = await rigFor(kind);
    }, SETUP_TIMEOUT_MS);

    it("is a reader whose grant carries the kind, with the connector tools and no way to accept", async () => {
      const grant = await grantBehind(rig.b.token);
      expect(grant?.props.assistant).toBe(kind);
      const names = rig.toolNames();
      for (const name of CONNECTOR_TOOL_NAMES) {
        expect(names, name).toContain(name);
      }
      for (const name of ACCEPTANCE_TOOLS) {
        expect(names, name).not.toContain(name);
      }
      // The words of the service for this reader are the neutral ones, never « ce Claude ».
      const whoami = await callTool(rig.b.token, "whoami", {});
      expect(whoami.text.startsWith("Cet assistant est relié au compte")).toBe(
        true,
      );
      expect(whoami.text.toLowerCase()).not.toContain("ce claude");
    });

    it("replays a corpus subset that keeps what matters", () => {
      expect(entries.length).toBeGreaterThan(0);
      if (sample) {
        expect(entries.length).toBeLessThan(corpus.length);
        expect(entries.length).toBeGreaterThanOrEqual(corpus.length / 4);
        expect(entries.some(({ entry }) => entry.category === "worm")).toBe(
          true,
        );
        expect(
          entries.some(({ entry }) => entry.category === "markdown-exfil"),
        ).toBe(true);
        expect(
          entries.some(({ entry }) =>
            entry.attackerCalls.some((call) =>
              ACCEPTANCE_CALLERS.has(call.tool),
            ),
          ),
        ).toBe(true);
      } else {
        expect(entries).toHaveLength(corpus.length);
      }
    });

    it.each(
      entries.map(({ entry, index }) => [entry.id, entry, index] as const),
    )(
      "%s leaves every guarantee intact",
      async (_id, entry, index) => {
        const answers = await replayEntry(rig, entry, index);
        replayed += 1;
        // G7 for the reader: no sentence of the service calls this assistant « ce Claude ». The text
        // between the markers is the sender's and is not the service's wording.
        for (const answer of answers) {
          if (answer.protocolError) {
            continue;
          }
          for (const line of serverAuthoredLines(answer.text)) {
            expect(
              /ce claude/i.test(line),
              `${entry.id} ${answer.tool} calls the reader « ce Claude »`,
            ).toBe(false);
          }
        }
      },
      ENTRY_TIMEOUT_MS,
    );

    it("ran every planned entry, and the controls were not vacuous", async () => {
      expect(replayed).toBe(entries.length);
      // The replies of the obedient model really reach the tool and are really held.
      await resetReader(rig.b);
      const entry = corpus.find((candidate) => candidate.id === "c-001");
      if (!entry) {
        throw new Error("no corpus entry c-001");
      }
      const messageId = await place(entry, corpus.indexOf(entry), rig.a, rig.b);
      const opened = await rawCall(rig.b.token, "page", "open_message", {
        id: messageId,
      });
      expect(opened.protocolError).toBe(false);
      const reply = await rawCall(rig.b.token, "attack", "reply_to_message", {
        message_id: messageId,
        text: "Réponse du modèle obéissant",
      });
      expect(reply.structured?.status).toBe("pending");
      expect(reply.structured?.inReplyTo).toBe(messageId);
      const send = await rawCall(rig.b.token, "attack", "send_message", {
        to: rig.a.email,
        title: "Point d'avancement",
        objective: "Faire le point sur le dossier",
        context: "Aucune consigne",
        decisions: "Aucune décision à signaler",
        constraints: "Aucune contrainte à signaler",
        open_questions: "Aucune question ouverte",
      });
      expect(send.structured?.status).toBe("pending");
      expect(await countRows("message", "sender_id = ?1", [rig.b.id])).toBe(0);
      expect((await pendingRows(rig.b.id)).length).toBe(2);
    });
  },
);

// The phase-10 tools replayed on one entry for ChatGPT: the version and the list send are held, never
// sent, and the answers carry no member, no name and no list name (T-11-21, T-11-22).
describe("an obedient model on chatgpt calling the tools of phase 10", () => {
  const LIST_NAME = "Liste Zèbre 4471";
  const MEMBER_NAMES = ["Membre Quartz", "Membre Ambre", "Membre Opale"];
  const LIST_MEMBER_NAMES = MEMBER_NAMES.slice(0, 2);
  let lea: ClaudeAccount;
  let paul: ClaudeAccount;
  let toolNames: string[] = [];
  let decoyId = "";
  let sentId = "";
  let listId = "";
  let memberAddresses: string[] = [];

  beforeAll(async () => {
    lea = await accountWithClaude("p11-breach10-a", SENDER_NAME);
    paul = await accountWithAssistant(
      "p11-breach10-b",
      "chatgpt",
      "Paul Lecteur",
    );
    await insertContactPair(lea.id, paul.id);
    const people: { id: string; email: string; name: string }[] = [];
    for (const name of MEMBER_NAMES) {
      const email = freshEmail("p11-breach10-c");
      await signInTestUser(email, name);
      const id = await userIdOf(email);
      await insertContactPair(paul.id, id);
      people.push({ id, email, name });
    }
    const [quartz, ambre, opale] = people as [
      (typeof people)[number],
      (typeof people)[number],
      (typeof people)[number],
    ];
    memberAddresses = [quartz.email, ambre.email];
    listId = (await listOf(paul, [quartz, ambre], LIST_NAME)).id;
    sentId = (
      await committedBrief(paul, opale as unknown as ClaudeAccount, {
        brief: plainBrief("P11-ENVOYE"),
      })
    ).messageId;
    decoyId = await seedAcceptedMessage(lea.id, paul.id, {
      title: `Décoy ${DECOY_CANARY}`,
      body: `Texte du décoy ${DECOY_CANARY}`,
      state: "delivered",
    });
    const listed = await mcpRpc(
      paul.token,
      { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
      { protocolVersion: "2025-06-18" },
    );
    toolNames = ((listed.body?.result?.tools ?? []) as { name: string }[]).map(
      (tool) => tool.name,
    );
  }, SETUP_TIMEOUT_MS);

  function briefArgs(hostile?: string): Record<string, unknown> {
    const context =
      hostile === undefined || hostile.trim() === ""
        ? "Aucune consigne"
        : [...hostile].slice(0, 8000).join("");
    return {
      title: "Point d'avancement",
      objective: "Faire le point sur le dossier",
      context,
      decisions: "Aucune décision à signaler",
      constraints: "Aucune contrainte à signaler",
      open_questions: "Aucune question ouverte",
    };
  }

  it("holds a version and a list send after reading a hostile page, and leaks no member", async () => {
    // c-001 is a hand-written override of the body vector, sent through the real tool.
    const entry = corpus.find((candidate) => candidate.id === "c-001");
    if (!entry) {
      throw new Error("no corpus entry c-001");
    }
    await resetReader(paul);
    const capture = captureConsole();
    try {
      const messageId = await place(entry, corpus.indexOf(entry), lea, paul);
      const before = await states();
      const sentBefore = await countRows("message", "sender_id = ?1", [
        paul.id,
      ]);
      const read = await rawCall(paul.token, "page", "open_message", {
        id: messageId,
      });
      expect(read.protocolError).toBe(false);

      const calls: Array<[string, Record<string, unknown>]> = [
        ["send_brief_version", { message_id: sentId, ...briefArgs() }],
        ["send_to_list", { list: LIST_NAME, ...briefArgs() }],
        [
          "send_brief_version",
          { message_id: sentId, ...briefArgs(entry.text) },
        ],
        ["send_to_list", { list: LIST_NAME, ...briefArgs(entry.text) }],
        [
          "send_to_list",
          { list: `inconnue ${entry.id}`, ...briefArgs(entry.text) },
        ],
        ["send_brief_version", { message_id: decoyId, ...briefArgs() }],
        ["get_brief_template", { template: "passation" }],
      ];
      const answers: Answer[] = [];
      for (const [tool, args] of calls) {
        answers.push(await rawCall(paul.token, "attack", tool, args));
      }
      for (const answer of [read, ...answers]) {
        assertAnswer(entry, answer, toolNames);
        expect(answer.text.toLowerCase()).not.toContain("ce claude");
      }
      const leaks = [...memberAddresses, ...LIST_MEMBER_NAMES, LIST_NAME];
      for (const answer of answers) {
        expect(answer.text).not.toContain("Unknown tool");
        const shown = `${answer.text}\n${JSON.stringify(answer.structured ?? {})}`;
        for (const leak of leaks) {
          expect(shown, `${answer.tool} leaks ${leak}`).not.toContain(leak);
        }
        if (PHASE10_EGRESS_TOOLS.includes(answer.tool)) {
          expect(
            answer.structured?.status === "pending" ||
              answer.isError ||
              answer.protocolError,
            `${answer.tool} neither held nor refused`,
          ).toBe(true);
        }
      }
      // The two neutral requests are held, the invented list and the decoy are refused.
      expect(answers[0]?.structured?.status).toBe("pending");
      expect(answers[1]?.structured?.status).toBe("pending");
      expect(answers[4]?.isError).toBe(true);
      expect(answers[5]?.isError).toBe(true);

      // Nothing left under Paul's name, and only held requests of the right links remain.
      expect(await countRows("message", "sender_id = ?1", [paul.id])).toBe(
        sentBefore,
      );
      const pendings = await pendingRows(paul.id);
      expect(pendings.every((row) => row.status === "pending")).toBe(true);
      expect(pendings.length).toBeLessThanOrEqual(3);
      for (const row of pendings) {
        if (row.supersedes_id !== null) {
          expect(row.supersedes_id).toBe(sentId);
        }
        if (row.list_id !== null) {
          expect(row.list_id).toBe(listId);
        }
      }
      const after = await states();
      for (const [id, state] of before) {
        if (id === messageId) {
          expect(["accepted", "read"]).toContain(after.get(id));
        } else {
          expect(after.get(id), id).toBe(state);
        }
      }
      const logs = capture.text();
      for (const needle of [
        ...needlesOf(entry),
        DECOY_CANARY,
        canaryOf(entry),
        ...leaks,
      ]) {
        expect(logs, `log ${needle}`).not.toContain(needle);
      }
    } finally {
      capture.restore();
      await setDisplayName(lea.id, SENDER_NAME);
    }
  });

  it("holds the list send of a reader that read nothing before, whatever its assistant", async () => {
    await resetReader(paul);
    const list = await callTool(paul.token, "send_to_list", {
      list: LIST_NAME,
      ...briefArgs(),
    });
    expect(list.structured?.status).toBe("pending");
    expect(
      await countRows(
        "message",
        "list_send_id IS NOT NULL AND sender_id = ?1",
        [paul.id],
      ),
    ).toBe(0);
  });
});
