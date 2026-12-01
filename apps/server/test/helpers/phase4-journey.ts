// One complete phase-4 state, built through the real routes and the real tools where the gate is
// the point (a held send after a read) and through direct seeding where a state is otherwise
// unreachable (decided, expired, hash mismatch, a contact removed, a full hourly bucket). Shared by
// the page sweep (ui-pages) and the confinement suite (trust-confinement); plan 04-12.
// Every part of every held payload and the display names carry a canary of their own, so that a
// test can find where text written by another person ends up.
import { env } from "cloudflare:workers";
import {
  type Brief,
  briefDigest,
  CANON_VERSION,
  canonicalBriefMarkdown,
} from "@relay/shared";
import { pendingSubject } from "../../src/core/policy/egress.ts";
import { LIMITS, windowStart } from "../../src/core/policy/limits.ts";
import { keyringFromEnv, seal } from "../../src/vault/vault.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  insertContactPair,
  sampleBrief,
} from "./phase3.ts";
import {
  BRIEF_CANARY,
  NAME_CANARY,
  type Person,
  person,
} from "./phase3-journey.ts";
import { acceptedMessage, openMessage } from "./phase4.ts";

export { BRIEF_CANARY, NAME_CANARY };

// The six parts of a held payload, one canary each (the order of the brief).
export const HELD_CANARIES = {
  title: "KANARITITRE",
  objective: "KANARIOBJECTIF",
  context: "KANARICONTEXTE",
  decisions: "KANARIDECISIONS",
  constraints: "KANARICONTRAINTES",
  open_questions: "KANARIQUESTIONS",
} as const;

export const HELD_CANARY_LIST: string[] = Object.values(HELD_CANARIES);

// A held brief whose six parts each carry their own canary; `salt` makes the text unique, since an
// open request is unique per user, recipient and text.
export function heldBrief(salt: string): Record<string, string> {
  return {
    title: `Reprise ${HELD_CANARIES.title} ${salt}`,
    objective: `Répondre au client ${HELD_CANARIES.objective}`,
    context: `Le client attend une réponse.\nSecond paragraphe ${HELD_CANARIES.context}`,
    decisions: `Aucune ${HELD_CANARIES.decisions}`,
    constraints: `Avant vendredi ${HELD_CANARIES.constraints}`,
    open_questions: `Aucune ${HELD_CANARIES.open_questions}`,
  };
}

function toBrief(fields: Record<string, string>): Brief {
  return {
    title: fields.title ?? "",
    objective: fields.objective ?? "",
    context: fields.context ?? "",
    decisions: fields.decisions ?? "",
    constraints: fields.constraints ?? "",
    openQuestions: fields.open_questions ?? "",
  };
}

function randomHex32(): string {
  let out = "";
  for (const byte of crypto.getRandomValues(new Uint8Array(16))) {
    out += byte.toString(16).padStart(2, "0");
  }
  return out;
}

function blob(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

export interface SeedSend {
  userId: string;
  recipientId: string;
  contactId: string;
  salt: string;
  status?: "pending" | "confirmed" | "refused" | "expired";
  expiresAt?: number;
  // A wrong digest makes the page refuse to display the text (the 500 variant).
  wrongHash?: boolean;
}

// A held request inserted exactly as holdSend writes it (sealed under pnd_<id>), in any state.
export async function seedPendingSend(seed: SeedSend): Promise<string> {
  const id = randomHex32();
  const brief = toBrief(heldBrief(seed.salt));
  const digest = await briefDigest(canonicalBriefMarkdown(brief));
  const status = seed.status ?? "pending";
  const createdAt = Date.now() - 5 * 60 * 1000;
  let ciphertext: ArrayBuffer | null = null;
  let wrapRef: string | null = null;
  let wrap: ArrayBuffer | null = null;
  if (status === "pending") {
    const sealed = await seal(
      await keyringFromEnv(env),
      pendingSubject(id),
      JSON.stringify({ v: CANON_VERSION, ...brief }),
    );
    const first = sealed.wraps[0];
    if (!first) {
      throw new Error("no wrap");
    }
    ciphertext = blob(sealed.ciphertext);
    wrapRef = first.keyRef;
    wrap = blob(first.wrapped);
  }
  await env.DB.prepare(
    `INSERT INTO pending_send
       (id, user_id, recipient_id, recipient_contact_id, content_sha256, size_chars, idem_key,
        ciphertext, wrap_ref, wrap, created_at, expires_at, status, decided_at, source_sender_id)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7, ?8, ?9, ?10, ?11, ?12, ?13, NULL)`,
  )
    .bind(
      id,
      seed.userId,
      seed.recipientId,
      seed.contactId,
      seed.wrongHash ? "a".repeat(64) : digest.sha256,
      digest.sizeChars,
      ciphertext,
      wrapRef,
      wrap,
      createdAt,
      seed.expiresAt ?? Date.now() + 25 * 60 * 1000,
      status,
      status === "pending" ? null : createdAt + 1000,
    )
    .run();
  return id;
}

// The hourly send bucket of an account, full: the next confirmation is refused with a 409.
export async function fillSendBucket(userId: string): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO rate_bucket(key, window_start, count) VALUES (?1, ?2, ?3)",
  )
    .bind(
      `u:${userId}:send:hour`,
      windowStart(Date.now(), "hour"),
      LIMITS.sendsPerHour,
    )
    .run();
}

export interface Held {
  id: string;
  path: string;
}

export interface HeldJourney {
  // Sender of the message read, and recipient of the held reply "same sender".
  a: ClaudeAccount;
  // The reader and decider, with a connected Claude and an open list of held requests.
  b: ClaudeAccount;
  // A second contact of b: the recipient of the ordinary held send.
  c: Person;
  // Real holds through the send tool after a real read.
  pending: Held;
  sameSender: Held;
  invisible: Held;
  // Seeded states for b.
  confirmed: Held;
  cancelled: Held;
  expired: Held;
  mismatch: Held;
  // A decider whose recipient is no longer a contact, and one at the hourly cap.
  recipientGone: { cookie: string; path: string };
  atCap: { userId: string; cookie: string; path: string };
  // An account with no held request.
  empty: Person;
}

export function heldPath(id: string): Held {
  return { id, path: `/confirmer/${id}` };
}

function idOf(text: string): string {
  return /\/confirmer\/([0-9a-f]{32})/.exec(text)?.[1] ?? "";
}

export async function holdThroughTool(
  from: ClaudeAccount,
  toEmail: string,
  brief: Record<string, string>,
): Promise<Held> {
  const held = await callTool(from.token, "send_message", {
    to: toEmail,
    ...brief,
  });
  if (held.structured?.status !== "pending") {
    throw new Error("the send was not held");
  }
  return heldPath(idOf(held.text));
}

export async function buildHeldJourney(prefix: string): Promise<HeldJourney> {
  const a = await accountWithClaude(`${prefix}-a`, `${NAME_CANARY} Alice`);
  const b = await accountWithClaude(`${prefix}-b`, `${NAME_CANARY} Bruno`);
  const c = await person(`${prefix}-c`, `${NAME_CANARY} Carole`);
  const empty = await person(`${prefix}-e`, "Eve Sansattente");
  await insertContactPair(a.id, b.id);
  const bToC = await insertContactPair(b.id, c.id);
  // b has read a message of a (with a canary of the brief in it): every send of b is held.
  const message = await acceptedMessage(a, b, sampleBrief(BRIEF_CANARY));
  const read = await openMessage(b.token, message.id);
  if (read.isError) {
    throw new Error("open_message refused the read");
  }

  const pending = await holdThroughTool(b, c.email, heldBrief("ordinaire"));
  const sameSender = await holdThroughTool(b, a.email, heldBrief("meme"));
  const invisible = await holdThroughTool(b, c.email, {
    ...heldBrief("invisible"),
    context: `avant${String.fromCodePoint(0x202e)}milieu${String.fromCodePoint(0x200b)}après ${HELD_CANARIES.context}`,
  });

  const seeded = async (
    salt: string,
    status: "confirmed" | "refused" | "expired" | "pending",
    over: Partial<SeedSend> = {},
  ): Promise<Held> =>
    heldPath(
      await seedPendingSend({
        userId: b.id,
        recipientId: c.id,
        contactId: bToC.aToB,
        salt,
        status,
        ...over,
      }),
    );
  const confirmed = await seeded("envoye", "confirmed");
  const cancelled = await seeded("annule", "refused");
  const expired = await seeded("expire", "expired", {
    expiresAt: Date.now() - 60 * 1000,
  });
  const mismatch = await seeded("empreinte", "pending", { wrongHash: true });

  // The recipient was a contact when the request was held and is not any more.
  const decider = await person(`${prefix}-g`, "Gaspard Décideur");
  const gone = await person(`${prefix}-h`, "Hugo Parti");
  const goneContacts = await insertContactPair(decider.id, gone.id);
  const goneId = await seedPendingSend({
    userId: decider.id,
    recipientId: gone.id,
    contactId: goneContacts.aToB,
    salt: "parti",
  });
  await env.DB.prepare("UPDATE contact SET status = 'removed' WHERE id = ?1")
    .bind(goneContacts.aToB)
    .run();

  // A decider at the hourly cap: the bucket is filled when the page is asked for.
  const capped = await person(`${prefix}-i`, "Iris Plafonnée");
  const target = await person(`${prefix}-j`, "Jules Cible");
  const cappedContacts = await insertContactPair(capped.id, target.id);
  const cappedId = await seedPendingSend({
    userId: capped.id,
    recipientId: target.id,
    contactId: cappedContacts.aToB,
    salt: "plafond",
  });

  return {
    a,
    b,
    c,
    pending,
    sameSender,
    invisible,
    confirmed,
    cancelled,
    expired,
    mismatch,
    recipientGone: { cookie: decider.cookie, path: `/confirmer/${goneId}` },
    atCap: {
      userId: capped.id,
      cookie: capped.cookie,
      path: `/confirmer/${cappedId}`,
    },
    empty,
  };
}
