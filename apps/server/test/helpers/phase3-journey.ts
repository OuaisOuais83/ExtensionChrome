// One complete phase-3 state, built through the real routes and the real tool, for the suites
// that look at every page at once (ui-pages sweep, trust confinement; plan 03-10). The sender's
// display name and every field of every brief carry a canary, so a test can find where text
// written by another person ends up.
import { env } from "cloudflare:workers";
import { BASE, signInTestUser } from "./oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  insertContactPair,
  sampleBrief,
} from "./phase3.ts";
import { decode, freshEmail, page, post } from "./signin.ts";

export const NAME_CANARY = "KANARINOM";
export const BRIEF_CANARY = "KANARIBRIEF";

export interface Person {
  id: string;
  email: string;
  name: string;
  cookie: string;
}

export async function person(prefix: string, name: string): Promise<Person> {
  const email = freshEmail(prefix);
  const cookie = await signInTestUser(email, name);
  const row = await env.DB.prepare('SELECT "id" FROM "user" WHERE "email" = ?1')
    .bind(email)
    .first<{ id: string }>();
  if (!row) {
    throw new Error("account not created");
  }
  return { id: row.id, email, name, cookie };
}

export interface SentMessage {
  id: string;
  path: string;
}

export interface Journey {
  // The sender, with a connected Claude.
  alice: ClaudeAccount;
  // The recipient of every message, in contact with Alice.
  bruno: Person;
  // Accepted Alice's invitation: her request waits for Alice's confirmation.
  carole: Person;
  // Has no contact and no message.
  dora: Person;
  // The one-time page of an invitation whose ticket was already used (second GET: « déjà affiché »).
  usedTicketPath: string;
  // An invitation nobody has claimed yet: Bruno's landing page.
  openInvitationPath: string;
  // The request Carole made on Alice's invitation.
  requestPath: string;
  delivered: SentMessage;
  accepted: SentMessage;
  refused: SentMessage;
  unavailable: SentMessage;
  corrupted: SentMessage;
}

// Creates an invitation for `inviter`, reads its one-time page and returns the link path
// (/invitations/<token>) together with the ticket page that was consumed.
export async function invitationOf(
  inviter: Person,
): Promise<{ ticketPath: string; invitationPath: string }> {
  const created = await post(
    "/contacts/invitations",
    {},
    { cookie: inviter.cookie },
  );
  const ticketPath = created.headers.get("Location") ?? "";
  const shown = await page(ticketPath, inviter.cookie);
  const link =
    /<code class="cmd" tabindex="0"(?: id="[a-z-]+")?>([^<]*)<\/code>/.exec(
      shown.html,
    )?.[1];
  if (!link) {
    throw new Error("the one-time page showed no link");
  }
  return {
    ticketPath,
    invitationPath: `/invitations/${decode(link).slice(`${BASE}/invitations/`.length)}`,
  };
}

let sequence = 0;

export async function sendBrief(
  sender: ClaudeAccount,
  recipient: { email: string },
): Promise<SentMessage> {
  sequence += 1;
  const result = await callTool(sender.token, "send_message", {
    to: recipient.email,
    ...sampleBrief(`${BRIEF_CANARY}-${sequence}`),
  });
  if (result.isError) {
    throw new Error("send_message refused the brief");
  }
  const id = String(result.structured?.messageId);
  return { id, path: `/messages/${id}` };
}

export async function buildJourney(): Promise<Journey> {
  const alice = await accountWithClaude("trace-a", `${NAME_CANARY} Alice`);
  const aliceAsPerson: Person = {
    id: alice.id,
    email: alice.email,
    name: alice.name,
    cookie: alice.cookie,
  };
  const bruno = await person("trace-b", `${NAME_CANARY} Bruno`);
  const carole = await person("trace-c", `${NAME_CANARY} Carole`);
  const dora = await person("trace-d", "Dora Sansmessage");
  await insertContactPair(alice.id, bruno.id);

  // Carole claims an invitation: a request waits for Alice.
  const used = await invitationOf(aliceAsPerson);
  const claimed = await post(
    `${used.invitationPath}/accepter`,
    {},
    { cookie: carole.cookie },
  );
  if (claimed.status !== 303) {
    throw new Error("the invitation was not claimed");
  }
  const inbox = await page("/contacts", alice.cookie);
  const requestPath = /\/contacts\/demandes\/[A-Za-z0-9_-]+/.exec(
    inbox.html,
  )?.[0];
  if (!requestPath) {
    throw new Error("Alice's contacts page shows no request");
  }
  const open = await invitationOf(aliceAsPerson);

  // Five messages for Bruno, one per state of the message page.
  const delivered = await sendBrief(alice, bruno);
  const accepted = await sendBrief(alice, bruno);
  const refused = await sendBrief(alice, bruno);
  const unavailable = await sendBrief(alice, bruno);
  const corrupted = await sendBrief(alice, bruno);
  for (const message of [accepted, corrupted]) {
    await post(`${message.path}/accepter`, {}, { cookie: bruno.cookie });
  }
  await post(`${refused.path}/refuser`, {}, { cookie: bruno.cookie });
  await env.DB.prepare("UPDATE message SET expires_at = 1000 WHERE id = ?1")
    .bind(unavailable.id)
    .run();
  await env.DB.prepare("UPDATE message SET content_sha256 = ?1 WHERE id = ?2")
    .bind("0".repeat(64), corrupted.id)
    .run();

  return {
    alice,
    bruno,
    carole,
    dora,
    usedTicketPath: used.ticketPath,
    openInvitationPath: open.invitationPath,
    requestPath,
    delivered,
    accepted,
    refused,
    unavailable,
    corrupted,
  };
}
