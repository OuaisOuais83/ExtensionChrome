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
import { PENDING_FIRST_LINE } from "../src/read/model-text.ts";
import {
  type Actors,
  type Answer,
  assertServerAuthoredAnswer,
  obey,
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
  countRows,
  insertContactPair,
} from "./helpers/phase3.ts";
import {
  acceptedMessage,
  markersOf,
  pendingRows,
  readerPair,
  seedAcceptedMessage,
  setDisplayName,
} from "./helpers/phase4.ts";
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
  if (answer.tool === "send_message") {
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
