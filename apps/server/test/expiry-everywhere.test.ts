// A message is unreadable everywhere from its exact expires_at (plan 05-07, RECV-07, UI-SPEC
// « Read-time expiry rule », success criterion 3). For each stored state a message can be open in
// (delivered, accepted, read) the Worker clock is put one millisecond before expires_at (the
// positive control: the live state shows on every surface), then on expires_at itself, while the
// stored state still says open and the bytes are still there as between the instant and the next
// hourly run: no page and no tool shows the text or offers an action, and the POSTs change
// nothing. The scheduled export then destroys the bytes and every surface renders the same as it
// did before. An end of contact and a natural expiry leave the same fact and sentence behind.
// Phase-3, phase-4 and phase-5 helpers, unique e-mails, a fake Date for the Worker clock.
import {
  createExecutionContext,
  waitOnExecutionContext,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { fmtDuration } from "../src/core/policy/egress.ts";
import { claimReminder } from "../src/core/reminders.ts";
import { MESSAGE_TTL_MS } from "../src/core/send-message.ts";
import worker from "../src/index.ts";
import { NOT_FOUND_TEXT } from "../src/read/model-text.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  insertContactPair,
} from "./helpers/phase3.ts";
import {
  openMessage,
  readerPair,
  seedAcceptedMessage,
  tableSnapshot,
} from "./helpers/phase4.ts";
import {
  contactIdOf,
  endContactOnWeb,
  keyCount,
  messageRow,
  normaliseForCompare,
  recallOnWeb,
  sendBrief,
} from "./helpers/phase5.ts";
import { decode, h1Of, page, post } from "./helpers/signin.ts";

const NBSP = String.fromCharCode(0xa0);
const MINUTE = 60 * 1000;
const DAY = 24 * 3600 * 1000;
const CANARY = "CANARY-EX";
const EXPIRED_PHRASE =
  "durée de validité passée, ou contact terminé avant l'acceptation";

afterEach(() => {
  vi.useRealTimers();
});

function setClock(ms: number): void {
  if (!vi.isFakeTimers()) {
    vi.useFakeTimers({ toFake: ["Date"] });
  }
  vi.setSystemTime(ms);
}

function plain(text: string): string {
  return text.replaceAll(NBSP, " ");
}

// The text of a fragment: tags replaced by a space, entities decoded, white space collapsed.
function strip(html: string): string {
  return plain(decode(html.replace(/<[^>]*>/g, " ")))
    .replace(/\s+/g, " ")
    .trim();
}

// The facts of the first definition list, in order: [term, text of the value].
function factsOf(html: string): [string, string][] {
  const list = /<dl class="facts">(.*?)<\/dl>/s.exec(html)?.[1] ?? "";
  return [...list.matchAll(/<div><dt>(.*?)<\/dt><dd>(.*?)<\/dd><\/div>/gs)].map(
    (match) => [strip(match[1] ?? ""), strip(match[2] ?? "")],
  );
}

function factOf(html: string, term: string): string | undefined {
  return factsOf(html).find(([name]) => name === term)?.[1];
}

// The <li class="row card"> of a list page that links to `href`, as plain text; undefined when the
// page has no such row.
function rowText(html: string, href: string): string | undefined {
  const row = html
    .split('<li class="row card">')
    .slice(1)
    .find((item) => item.includes(`href="${href}"`));
  return row === undefined ? undefined : strip(row);
}

async function runScheduled(): Promise<void> {
  const ctx = createExecutionContext();
  await worker.scheduled(
    {
      scheduledTime: Date.now(),
      cron: "17 * * * *",
      noRetry() {},
    } as ScheduledController,
    env,
    ctx,
  );
  await waitOnExecutionContext(ctx);
}

type Stored = "delivered" | "accepted" | "read";

interface Scenario {
  a: ClaudeAccount;
  b: ClaudeAccount;
  stored: Stored;
  // The instant the validity of every message of the scenario ends.
  at: number;
  // The message every surface is read on.
  main: string;
  // A twin read through open_message (reading it can change its state).
  twinOpen: string;
  // A twin the POST controls act on.
  twinPost: string;
  // delivered only: a twin that b accepts as the control of the accept POST.
  twinAccept: string | null;
}

async function makeMessage(
  a: ClaudeAccount,
  b: ClaudeAccount,
  stored: Stored,
  label: string,
  at: number,
): Promise<string> {
  const sent = await sendBrief(a, b.email, `${CANARY}-${stored}-${label}`);
  if (stored !== "delivered") {
    const accepted = await post(
      `/messages/${sent.id}/accepter`,
      {},
      { cookie: b.cookie },
    );
    expect(accepted.status).toBe(303);
  }
  if (stored === "read") {
    const read = await openMessage(b.token, sent.id);
    expect(read.isError).toBe(false);
  }
  const before = await messageRow(sent.id);
  // The validity written at the send is the constant, nothing else.
  expect((before?.expires_at ?? 0) - (before?.created_at ?? 0)).toBe(
    MESSAGE_TTL_MS,
  );
  expect(before?.state).toBe(stored);
  await env.DB.prepare("UPDATE message SET expires_at = ?2 WHERE id = ?1")
    .bind(sent.id, at)
    .run();
  return sent.id;
}

async function build(stored: Stored): Promise<Scenario> {
  const { a, b } = await readerPair(`p5-ex-${stored}`);
  const at = Date.now() + 2 * MINUTE;
  const main = await makeMessage(a, b, stored, "main", at);
  const twinOpen = await makeMessage(a, b, stored, "open", at);
  const twinPost = await makeMessage(a, b, stored, "post", at);
  const twinAccept =
    stored === "delivered"
      ? await makeMessage(a, b, stored, "accept", at)
      : null;
  return { a, b, stored, at, main, twinOpen, twinPost, twinAccept };
}

interface Look {
  inboxRow: string | undefined;
  messageStatus: number;
  messageH1: string;
  messageHtml: string;
  downloadStatus: number;
  envoisRow: string | undefined;
  envoiStatus: number;
  envoiHtml: string;
  recallPageStatus: number;
  listInbox: string;
  listSent: string;
}

// Everything a person or a Claude can read about one message, at the current Worker clock.
async function look(s: Scenario, id: string): Promise<Look> {
  const inbox = await page("/messages", s.b.cookie);
  const detail = await page(`/messages/${id}`, s.b.cookie);
  const download = await page(`/messages/${id}/original.md`, s.b.cookie);
  const envois = await page("/envois", s.a.cookie);
  const envoi = await page(`/envois/${id}`, s.a.cookie);
  const recall = await page(`/envois/${id}/rappeler`, s.a.cookie);
  const listInbox = await callTool(s.b.token, "list_inbox", {});
  const listSent = await callTool(s.a.token, "list_sent", {});
  return {
    inboxRow: rowText(inbox.html, `/messages/${id}`),
    messageStatus: detail.response.status,
    messageH1: h1Of(detail.html),
    messageHtml: detail.html,
    downloadStatus: download.response.status,
    envoisRow: rowText(envois.html, `/envois/${id}`),
    envoiStatus: envoi.response.status,
    envoiHtml: envoi.html,
    recallPageStatus: recall.response.status,
    listInbox: listInbox.text,
    listSent: listSent.text,
  };
}

const LIVE_WORD: Record<Stored, { inbox: string; envois: string }> = {
  delivered: { inbox: "À décider", envois: "Livré" },
  accepted: { inbox: "Accepté", envois: "Accepté" },
  read: { inbox: "Transmis à Claude", envois: "Transmis à Claude" },
};

const STATE_TABLES = [
  "message",
  "message_key",
  "notification",
  "credit_ledger",
];

function describeExpiry(stored: Stored): void {
  describe(`a ${stored} message`, () => {
    let s: Scenario;

    beforeAll(async () => {
      s = await build(stored);
    });

    it("shows its live state on every surface one millisecond before expires_at (positive controls)", async () => {
      setClock(s.at - 1);
      const live = await look(s, s.main);
      const word = LIVE_WORD[stored];
      // Recipient's inbox page and reading page.
      expect(live.inboxRow).toContain(word.inbox);
      expect(live.inboxRow).not.toContain("Expiré");
      expect(live.messageStatus).toBe(200);
      expect(live.messageH1).not.toBe("Ce message a expiré");
      if (stored === "delivered") {
        expect(live.messageHtml).toContain("Accepter ce message");
      } else {
        expect(live.messageHtml).toContain(`${CANARY}-${stored}-main`);
        expect(live.downloadStatus).toBe(200);
      }
      // Sender's pages.
      expect(live.envoisRow).toContain(word.envois);
      expect(live.envoisRow).not.toContain("Expiré");
      expect(live.envoiStatus).toBe(200);
      expect(factOf(live.envoiHtml, "Lisible jusqu'au")).toBeDefined();
      expect(factOf(live.envoiHtml, "Texte")).toBeUndefined();
      expect(live.envoiHtml).toContain(`${CANARY}-${stored}-main`);
      expect(live.recallPageStatus).toBe(stored === "read" ? 303 : 200);
      // Both tools.
      expect(live.listInbox).toContain(s.main);
      expect(live.listSent).toContain(s.main);
      expect(live.listSent).not.toContain("expiré le");
      if (stored !== "read") {
        expect(live.listSent).toContain("Le rappel");
      }
      // open_message, on a twin: reading can change the state.
      const open = await openMessage(s.b.token, s.twinOpen);
      expect(open.isError).toBe(false);
      expect(open.text).not.toContain(NOT_FOUND_TEXT);
      if (stored !== "delivered") {
        expect(open.text).toContain(`${CANARY}-${stored}-open`);
      }
      // The reminder count counts a delivered message while it is valid.
      const reminder = await claimReminder(env.DB, s.b.id, s.at - 1);
      expect(reminder.total).toBe(stored === "delivered" ? 4 : 0);
      // The POSTs work while the message is valid.
      if (stored !== "read") {
        const recalled = await recallOnWeb(s.a, s.twinPost);
        expect(recalled.status).toBe(303);
        expect(recalled.headers.get("Location")).not.toContain(
          "rappel-impossible",
        );
        expect((await messageRow(s.twinPost))?.state).toBe("recalled");
      }
      if (s.twinAccept !== null) {
        const accepted = await post(
          `/messages/${s.twinAccept}/accepter`,
          {},
          { cookie: s.b.cookie },
        );
        expect(accepted.status).toBe(303);
        expect((await messageRow(s.twinAccept))?.state).toBe("accepted");
      }
    });

    it("is unreadable and inert from expires_at itself, whatever its stored state and before any hourly run", async () => {
      setClock(s.at);
      const stored0 = await messageRow(s.main);
      expect(stored0?.state).toBe(stored);
      expect(stored0?.ciphertext).not.toBeNull();
      const gone = await look(s, s.main);
      // Recipient: « Expiré » with its date, no text, no action.
      expect(gone.inboxRow).toContain("Expiré");
      expect(gone.inboxRow).toContain("Expiré le");
      for (const live of [
        "À décider",
        "Accepté",
        "Transmis à Claude",
        "Examiner le message",
        "Lire le message",
      ]) {
        expect(gone.inboxRow, live).not.toContain(live);
      }
      expect(gone.messageStatus).toBe(404);
      expect(gone.messageH1).toBe("Ce message a expiré");
      for (const forbidden of [
        CANARY,
        "<textarea",
        "Accepter ce message",
        "Refuser ce message",
        "original.md",
      ]) {
        expect(gone.messageHtml, forbidden).not.toContain(forbidden);
      }
      expect(gone.downloadStatus).toBe(404);
      // Sender: « Expiré », « Expiré le », « Texte » = « Effacé », the hash, no recall.
      expect(gone.envoisRow).toContain("Expiré");
      expect(gone.envoisRow).toContain("Expiré le");
      for (const live of [
        "Livré",
        "Accepté",
        "Transmis à Claude",
        "Rappeler",
      ]) {
        expect(gone.envoisRow, live).not.toContain(live);
      }
      expect(gone.envoiStatus).toBe(200);
      expect(factOf(gone.envoiHtml, "Texte")).toBe("Effacé");
      expect(factOf(gone.envoiHtml, "Expiré le")).toBeDefined();
      expect(factOf(gone.envoiHtml, "Lisible jusqu'au")).toBeUndefined();
      expect(strip(gone.envoiHtml)).toContain(
        "Ce message n'est plus disponible",
      );
      expect(gone.envoiHtml).toContain("Empreinte SHA-256 du reçu");
      for (const forbidden of [
        CANARY,
        'class="untrusted"',
        'id="rappel"',
        "/rappeler",
      ]) {
        expect(gone.envoiHtml, forbidden).not.toContain(forbidden);
      }
      expect(gone.recallPageStatus).toBe(303);
      // list_inbox does not list it; list_sent words the expiry and offers no recall.
      expect(gone.listInbox).not.toContain(s.main);
      expect(gone.listInbox).not.toContain(CANARY);
      expect(gone.listSent).toContain(s.main);
      expect(gone.listSent).toContain(`expiré le`);
      expect(gone.listSent).toContain(EXPIRED_PHRASE);
      expect(gone.listSent).not.toContain("Le rappel");
      expect(gone.listSent).not.toContain(CANARY);
      // open_message answers the uniform text, with no content.
      const open = await openMessage(s.b.token, s.main);
      expect(open.text).toContain(NOT_FOUND_TEXT);
      expect(open.text).not.toContain(CANARY);
      const openTwin = await openMessage(s.b.token, s.twinOpen);
      expect(openTwin.text).toContain(NOT_FOUND_TEXT);
      expect(openTwin.text).not.toContain(CANARY);
      // Nothing awaits the recipient's decision any more.
      const reminder = await claimReminder(env.DB, s.b.id, s.at);
      expect(reminder).toEqual({ claimed: 0, total: 0 });
      // A POST to accept, refuse or recall changes nothing.
      const before = await tableSnapshot(STATE_TABLES);
      const attempts = [
        await post(`/messages/${s.main}/accepter`, {}, { cookie: s.b.cookie }),
        await post(`/messages/${s.main}/refuser`, {}, { cookie: s.b.cookie }),
        await recallOnWeb(s.a, s.main),
      ];
      for (const answer of attempts) {
        expect(answer.status).toBeLessThan(500);
      }
      expect(await tableSnapshot(STATE_TABLES)).toBe(before);
      expect((await messageRow(s.main))?.state).toBe(stored);
    });

    it("is destroyed by the hourly run within the hour, and every surface reads the same before and after", async () => {
      setClock(s.at + 10 * MINUTE);
      const ids = [s.main, s.twinOpen];
      for (const id of ids) {
        expect((await messageRow(id))?.ciphertext).not.toBeNull();
      }
      expect((await messageRow(s.main))?.state).toBe(stored);
      const before = normaliseForCompare(JSON.stringify(await look(s, s.main)));
      await runScheduled();
      for (const id of ids) {
        const row = await messageRow(id);
        expect(row?.state).toBe("expired");
        expect(row?.expires_at).toBe(s.at);
        expect(row?.ciphertext).toBeNull();
        expect(row?.purged_at).toBe(s.at + 10 * MINUTE);
        expect(await keyCount(id)).toBe(0);
      }
      const after = normaliseForCompare(JSON.stringify(await look(s, s.main)));
      expect(after).toBe(before);
      // Still unreadable, still the uniform answer.
      const open = await openMessage(s.b.token, s.main);
      expect(open.text).toContain(NOT_FOUND_TEXT);
      expect(await claimReminder(env.DB, s.b.id, Date.now())).toEqual({
        claimed: 0,
        total: 0,
      });
    });
  });
}

describeExpiry("delivered");
describeExpiry("accepted");
describeExpiry("read");

describe("the erasure leaves the same trace whatever closed the message", () => {
  let a: ClaudeAccount;
  let ended: ClaudeAccount;
  let natural: ClaudeAccount;
  let endedId: string;
  let naturalId: string;

  beforeAll(async () => {
    a = await accountWithClaude("p5-ex-er-a", "Alice Expéditrice");
    ended = await accountWithClaude("p5-ex-er-e", "Elie Fin");
    natural = await accountWithClaude("p5-ex-er-n", "Nora Durée");
    await insertContactPair(a.id, ended.id);
    await insertContactPair(a.id, natural.id);
    endedId = await seedAcceptedMessage(a.id, ended.id, {
      title: "t",
      body: `${CANARY}-ENDED`,
      state: "delivered",
    });
    naturalId = await seedAcceptedMessage(a.id, natural.id, {
      title: "t",
      body: `${CANARY}-NATURAL`,
      state: "delivered",
    });
  });

  async function trace(
    id: string,
  ): Promise<{ text: string; sentence: string }> {
    const { html } = await page(`/envois/${id}`, a.cookie);
    const sentence = /Ce message n'est plus disponible[^<]*/.exec(
      plain(decode(html)),
    )?.[0];
    return { text: factOf(html, "Texte") ?? "", sentence: sentence ?? "" };
  }

  it("renders « Texte » = « Effacé » and the same sentence for an end of contact and a natural expiry, before and after the hourly run", async () => {
    // The recipient ends the contact: the message waiting for their decision is closed and erased
    // at once.
    const ct = await contactIdOf(ended.id, a.id);
    expect((await endContactOnWeb(ended, ct, "supprimer")).status).toBe(303);
    const endedRow = await messageRow(endedId);
    expect(endedRow?.state).toBe("expired");
    expect(endedRow?.ciphertext).toBeNull();
    // The second one has run out but the hourly run has not passed.
    await env.DB.prepare("UPDATE message SET expires_at = ?2 WHERE id = ?1")
      .bind(naturalId, Date.now() - 1000)
      .run();
    const naturalRow = await messageRow(naturalId);
    expect(naturalRow?.state).toBe("delivered");
    expect(naturalRow?.ciphertext).not.toBeNull();

    const endedBefore = await trace(endedId);
    const naturalBefore = await trace(naturalId);
    expect(endedBefore.text).toBe("Effacé");
    expect(endedBefore.sentence).toContain("Ce message n'est plus disponible");
    expect(naturalBefore).toEqual(endedBefore);

    await runScheduled();
    expect((await messageRow(naturalId))?.ciphertext).toBeNull();
    expect((await messageRow(naturalId))?.state).toBe("expired");
    expect(await trace(naturalId)).toEqual(endedBefore);
    expect(await trace(endedId)).toEqual(endedBefore);
  });
});

describe("the validity is stated from the constant", () => {
  it("renders fmtDuration(MESSAGE_TTL_MS) in the lead and the legend of /envois, and the constant is thirty days", async () => {
    expect(MESSAGE_TTL_MS).toBe(30 * DAY);
    const { a } = await readerPair("p5-ex-ttl");
    const { html } = await page("/envois", a.cookie);
    const text = plain(decode(html));
    const ttl = fmtDuration(MESSAGE_TTL_MS);
    expect(text).toContain(
      `Chaque message reste lisible ${ttl}, puis il est effacé.`,
    );
    expect(text).toContain(`Expiré : sa durée de ${ttl} est passée`);
  });
});
