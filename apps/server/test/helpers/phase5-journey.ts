// One complete phase-5 state (plan 05-09), shared by the page sweep (ui-pages), the confinement
// suite (trust-confinement) and the no-side-effect and read-gate guards (phase5-guards): a sender
// with a message in each of the six states of the sender's pages plus a corrupted one, a recipient
// who read one (so is tainted) and holds a send, a stranger, people with no contact, a contact
// with a long list of messages, a blocked person with the link they created before the block, a
// link of the blocker claimed after the block (silenced) and a contact that was deleted. Built
// through the real routes and tools wherever the behaviour is the point; the expired and corrupted
// states are set by direct updates, as the page suites of 05-02 and 05-05 do. Test-only.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { BASE } from "./oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  insertContactPair,
} from "./phase3.ts";
import { NAME_CANARY, type Person, person } from "./phase3-journey.ts";
import { acceptedMessage, openMessage, seedAcceptedMessage } from "./phase4.ts";
import { heldBrief, holdThroughTool } from "./phase4-journey.ts";
import {
  becomeContacts,
  claim,
  contactIdOf,
  endContactOnWeb,
  invitationFor,
  recallOnWeb,
} from "./phase5.ts";
import { decode, post } from "./signin.ts";

export { NAME_CANARY };

// The six parts of a brief sent in the phase-5 fixtures, one canary each. All of them start with
// the phase-3 BRIEF_CANARY so that the older confinement helpers find them too.
export const PART_CANARIES = {
  title: "KANARIBRIEFTITRE",
  objective: "KANARIBRIEFOBJECTIF",
  context: "KANARIBRIEFCONTEXTE",
  decisions: "KANARIBRIEFDECISIONS",
  constraints: "KANARIBRIEFCONTRAINTES",
  open_questions: "KANARIBRIEFQUESTIONS",
} as const;

export const PART_CANARY_LIST: string[] = Object.values(PART_CANARIES);

// A brief whose six parts each carry their own canary; `salt` makes the text unique, since the
// same text sent twice the same day is one message.
export function partsBrief(salt: string): Record<string, string> {
  return {
    title: `Point ${PART_CANARIES.title} ${salt}`,
    objective: `Valider le calendrier ${PART_CANARIES.objective}`,
    context: `Le client attend un retour.\nSecond paragraphe ${PART_CANARIES.context}`,
    decisions: `Rien de décidé ${PART_CANARIES.decisions}`,
    constraints: `Avant vendredi ${PART_CANARIES.constraints}`,
    open_questions: `Quel créneau ${PART_CANARIES.open_questions}`,
  };
}

const BROWSER = { Accept: "text/html,application/xhtml+xml" };

// A page as a real browser asks for it: the navigation context (held sends, connected Claudes) is
// read only for requests that accept text/html.
export async function browse(path: string, cookie?: string) {
  const response = await SELF.fetch(`${BASE}${path}`, {
    redirect: "manual",
    headers: { ...BROWSER, ...(cookie ? { Cookie: cookie } : {}) },
  });
  const html = await response.text();
  return { response, html, text: decode(html) };
}

export type SentName =
  | "delivered"
  | "accepted"
  | "read"
  | "refused"
  | "recalled"
  | "expired"
  | "corrupted";

export interface Phase5Journey {
  // Sender, with a connected Claude. Contacts: b (active), h (blocked), gone (deleted).
  a: ClaudeAccount;
  // Recipient, with a connected Claude: read one message (tainted), holds one send.
  b: ClaudeAccount;
  // A stranger with a connected Claude: no contact, no message.
  c: ClaudeAccount;
  // No contact and no message.
  d: Person;
  // One contact, no message.
  e: Person;
  // Sender of 51 messages to t.
  s: Person;
  t: Person;
  // The blocked person of a, who created a link before the block and claimed a's link after it.
  h: Person;
  // The deleted contact of a.
  gone: Person;
  ids: Record<SentName, string>;
  // The contact ids a owns.
  ctB: string;
  ctH: string;
  ctGone: string;
  // The link h created before a blocked h: opened by a it shows « Vous avez bloqué cette personne ».
  hLinkPath: string;
  // The held send of b (after the read).
  heldPath: string;
}

async function sendParts(
  from: ClaudeAccount,
  to: ClaudeAccount,
  salt: string,
): Promise<string> {
  const sent = await callTool(from.token, "send_message", {
    to: to.email,
    ...partsBrief(salt),
  });
  if (sent.isError) {
    throw new Error(`send_message refused: ${sent.text}`);
  }
  return String(sent.structured?.messageId);
}

export async function buildPhase5Journey(
  prefix = "p5j",
): Promise<Phase5Journey> {
  const a = await accountWithClaude(`${prefix}-a`, `${NAME_CANARY} Alice`);
  const b = await accountWithClaude(`${prefix}-b`, `${NAME_CANARY} Bruno`);
  const c = await accountWithClaude(`${prefix}-c`, "Carole Inconnue");
  const d = await person(`${prefix}-d`, "Dora Sansmessage");
  const e = await person(`${prefix}-e`, "Emma Sansenvoi");
  const f = await person(`${prefix}-f`, "Farid Contact");
  const s = await person(`${prefix}-s`, "Sacha Beaucoup");
  const t = await person(`${prefix}-t`, "Tania Destinataire");
  const h = await person(`${prefix}-h`, `${NAME_CANARY} Hugo`);
  const gone = await person(`${prefix}-g`, `${NAME_CANARY} Gaspard`);

  await insertContactPair(a.id, b.id);
  await insertContactPair(e.id, f.id);
  await insertContactPair(s.id, t.id);

  // The six states and a corrupted message, one brief each.
  const ids = {} as Record<SentName, string>;
  ids.delivered = await sendParts(a, b, "delivered");
  ids.accepted = (await acceptedMessage(a, b, partsBrief("accepted"))).id;
  ids.read = (await acceptedMessage(a, b, partsBrief("read"))).id;
  if ((await openMessage(b.token, ids.read)).isError) {
    throw new Error("the message was not read");
  }
  ids.refused = await sendParts(a, b, "refused");
  const refused = await post(
    `/messages/${ids.refused}/refuser`,
    {},
    { cookie: b.cookie },
  );
  if (refused.status !== 303) {
    throw new Error("the message was not refused");
  }
  ids.recalled = await sendParts(a, b, "recalled");
  if ((await recallOnWeb(a, ids.recalled)).status !== 303) {
    throw new Error("the message was not recalled");
  }
  ids.expired = await sendParts(a, b, "expired");
  ids.corrupted = await sendParts(a, b, "corrupted");
  const now = Date.now();
  // Newest first and a clock that does not depend on the resolution.
  const order: SentName[] = [
    "delivered",
    "accepted",
    "read",
    "refused",
    "recalled",
    "expired",
    "corrupted",
  ];
  for (const [index, name] of order.entries()) {
    await env.DB.prepare("UPDATE message SET created_at = ?1 WHERE id = ?2")
      .bind(now - (index + 1) * 60_000, ids[name])
      .run();
  }
  // Expired: validity over, stored state still open and bytes still there (between expires_at and
  // the next hourly run).
  await env.DB.prepare("UPDATE message SET expires_at = ?1 WHERE id = ?2")
    .bind(now - 1000, ids.expired)
    .run();
  await env.DB.prepare("UPDATE message SET content_sha256 = ?1 WHERE id = ?2")
    .bind("0".repeat(64), ids.corrupted)
    .run();

  // b read a message, so b is tainted: its Claude's next send is held.
  const held = await holdThroughTool(b, a.email, heldBrief("p5"));

  // 51 messages of s, for the 50-row limit of /envois.
  for (let index = 0; index < 51; index += 1) {
    await seedAcceptedMessage(s.id, t.id, {
      title: `Message ${index}`,
      body: "Texte",
      state: "delivered",
      createdAt: now - 100_000 - index * 1000,
    });
  }

  // Contacts of a: gone (deleted), h (blocked, with the links on both sides).
  await becomeContacts(a, gone);
  await becomeContacts(a, h);
  const hLink = await invitationFor(h);
  const aLink = await invitationFor(a);
  const ctGone = await contactIdOf(a.id, gone.id);
  const ctH = await contactIdOf(a.id, h.id);
  const ctB = await contactIdOf(a.id, b.id);
  if ((await endContactOnWeb(a, ctGone, "supprimer")).status !== 303) {
    throw new Error("the contact was not deleted");
  }
  if ((await endContactOnWeb(a, ctH, "bloquer")).status !== 303) {
    throw new Error("the contact was not blocked");
  }
  // The blocked person claims the blocker's link: recorded, silenced.
  if ((await claim(h, aLink.path)).status !== 303) {
    throw new Error("the blocked person could not claim the link");
  }

  return {
    a,
    b,
    c,
    d,
    e,
    s,
    t,
    h,
    gone,
    ids,
    ctB,
    ctH,
    ctGone,
    hLinkPath: hLink.path,
    heldPath: held.path,
  };
}

// Every table of the schema, for « every table identical » (no sqlite, Cloudflare or migration
// bookkeeping table).
export async function allTables(): Promise<string[]> {
  const rows = await env.DB.prepare(
    `SELECT name FROM sqlite_master
      WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'
        AND name <> 'd1_migrations'
      ORDER BY name`,
  ).all<{ name: string }>();
  return rows.results.map((row) => row.name);
}
