// Shared helpers of the phase-10 suites (plan 10-03): a brief pair, brief variants (actions, a
// template filled in) and a brief taken through the real send core: committed or held. Test-only:
// nothing here is imported by src/. Escape every invisible character of a test text as \uXXXX.
import { env } from "cloudflare:workers";
import {
  BRIEF_TEMPLATES,
  type Brief,
  type TEMPLATE_FIELDS,
  type TemplateId,
} from "@relay/shared";
import { prepareListSend } from "../../src/core/list-send.ts";
import { holdSend } from "../../src/core/policy/egress.ts";
import { createList, setMembers } from "../../src/core/send-list.ts";
import {
  type BriefOptions,
  commitSend,
  DEFAULT_BRIEF_OPTIONS,
  type PreparedSend,
  prepareSend,
} from "../../src/core/send-message.ts";
import { prepareVersion, type VersionInput } from "../../src/core/version.ts";
import { type ClaudeAccount, insertContactPair } from "./phase3.ts";
import { readerPair } from "./phase4.ts";
import { ringOf } from "./phase8.ts";

// Two accounts with a connected Claude and an active contact pair: a is the sender, b the reader.
export { readerPair as briefPair };

// A valid brief of the core (camelCase fields). With a tag every field carries it, so a leak into a
// refusal or a log line is visible whatever the field.
export function plainBrief(tag = ""): Brief {
  const suffix = tag ? ` ${tag}` : "";
  return {
    title: `Lancement du site${suffix}`,
    objective: `Mettre en ligne la page d'accueil${suffix}`,
    context: `Le client attend une première version.\nLe budget est fixé${suffix}`,
    decisions: `Hébergement statique choisi${suffix}`,
    constraints: `Livraison avant vendredi${suffix}`,
    openQuestions: `Quel nom de domaine ?${suffix}`,
  };
}

// The brief and the actions of one send, as the options of the send core take them.
export function withActions(
  brief: Brief,
  actions: readonly string[],
): { brief: Brief; actions: readonly string[] } {
  return { brief, actions };
}

// A brief that follows a template: every required heading opens a line of its field, followed by
// one sentence. The title is free.
export function templatedBrief(id: TemplateId, tag = ""): Brief {
  const fields = BRIEF_TEMPLATES[id].fields;
  const filled = (field: (typeof TEMPLATE_FIELDS)[number]): string =>
    fields[field].headings
      .map((heading) => `${heading} une phrase de réponse${tag}.`)
      .join("\n");
  return {
    title: `${BRIEF_TEMPLATES[id].label}${tag ? ` ${tag}` : ""}`,
    objective: filled("objective"),
    context: filled("context"),
    decisions: filled("decisions"),
    constraints: filled("constraints"),
    openQuestions: filled("openQuestions"),
  };
}

export interface BriefSendSpec {
  brief?: Brief;
  actions?: readonly string[];
  options?: Partial<BriefOptions>;
  idempotencyKey?: string;
}

// The brief prepared by the real core for `to` (nothing written). Throws on a refusal so that a
// suite never goes on with a send that did not prepare.
export async function preparedBrief(
  from: ClaudeAccount,
  to: ClaudeAccount,
  spec: BriefSendSpec = {},
): Promise<PreparedSend> {
  const result = await prepareSend(
    { db: env.DB, ring: await ringOf(), senderId: from.id },
    {
      to: to.email,
      brief: spec.brief ?? plainBrief(),
      ...(spec.actions === undefined ? {} : { actions: spec.actions }),
      options: { ...DEFAULT_BRIEF_OPTIONS, ...spec.options },
      ...(spec.idempotencyKey === undefined
        ? {}
        : { idempotencyKey: spec.idempotencyKey }),
    },
  );
  if (!result.ok) {
    throw new Error(`prepareSend refused: ${result.reason}`);
  }
  return result.prepared;
}

// A brief that left: committed straight through commitSend.
export async function committedBrief(
  from: ClaudeAccount,
  to: ClaudeAccount,
  spec: BriefSendSpec = {},
): Promise<{ prepared: PreparedSend; messageId: string; sha256: string }> {
  const prepared = await preparedBrief(from, to, spec);
  const result = await commitSend(
    { db: env.DB, ring: await ringOf(), senderId: from.id },
    prepared,
  );
  if (!result.ok) {
    throw new Error(`commitSend refused: ${result.reason}`);
  }
  return {
    prepared,
    messageId: prepared.messageId,
    sha256: prepared.digest.sha256,
  };
}

// A brief held for the web: the request id of the held send.
export async function heldBrief(
  from: ClaudeAccount,
  to: ClaudeAccount,
  spec: BriefSendSpec = {},
): Promise<{ prepared: PreparedSend; pendingId: string }> {
  const prepared = await preparedBrief(from, to, spec);
  const held = await holdSend(
    env.DB,
    await ringOf(),
    prepared,
    null,
    Date.now(),
  );
  if (held.kind !== "held") {
    throw new Error(`brief not held: ${held.code}`);
  }
  return { prepared, pendingId: held.pendingId };
}

// The option columns of a stored message, as D1 holds them.
export function messageOptionsRow(id: string): Promise<{
  read_once: number;
  template: string | null;
  action_count: number;
  list_send_id: string | null;
  canon_v: number;
} | null> {
  return env.DB.prepare(
    "SELECT read_once, template, action_count, list_send_id, canon_v FROM message WHERE id = ?1",
  )
    .bind(id)
    .first();
}

// The option columns of a held request, as D1 holds them.
export function pendingOptionsRow(id: string): Promise<{
  read_once: number;
  template: string | null;
  canon_v: number | null;
  status: string;
} | null> {
  return env.DB.prepare(
    "SELECT read_once, template, canon_v, status FROM pending_send WHERE id = ?1",
  )
    .bind(id)
    .first();
}

// A version that left (plan 10-06): `from` makes a new version of the brief `previousId` through the
// real prepare and commit of the core, nothing held. Throws on a refusal so that a suite never goes
// on with a version that did not leave.
export async function committedVersion(
  from: ClaudeAccount,
  previousId: string,
  brief: Brief,
  extra: Omit<VersionInput, "previousId" | "brief"> = {},
): Promise<{ prepared: PreparedSend; messageId: string; sha256: string }> {
  const deps = { db: env.DB, ring: await ringOf(), senderId: from.id };
  const result = await prepareVersion(deps, { previousId, brief, ...extra });
  if (!result.ok) {
    throw new Error(`prepareVersion refused: ${result.reason}`);
  }
  const sent = await commitSend(deps, result.prepared);
  if (!sent.ok) {
    throw new Error(`commitSend refused: ${sent.reason}`);
  }
  return {
    prepared: result.prepared,
    messageId: result.prepared.messageId,
    sha256: result.prepared.digest.sha256,
  };
}

// The version columns of a stored message, as D1 holds them.
export function versionRow(id: string): Promise<{
  version_of: string | null;
  version_no: number | null;
  thread_id: string | null;
  reply_to_id: string | null;
  superseded_at: number | null;
  canon_v: number;
  recipient_id: string;
} | null> {
  return env.DB.prepare(
    `SELECT version_of, version_no, thread_id, reply_to_id, superseded_at, canon_v, recipient_id
       FROM message WHERE id = ?1`,
  )
    .bind(id)
    .first();
}

// A send list of `owner` (plan 10-08): the contact pair with each member is made when the owner has no
// contact row for them yet, then the list is created and its members set through the real core.
// Returns the list id, its name and the contact id the owner holds for each member (by user id).
// Throws on a refusal so that a suite never goes on with a list that did not form.
export async function listOf(
  owner: { id: string },
  members: readonly { id: string }[],
  name = "équipe marketing",
): Promise<{
  id: string;
  name: string;
  contactIds: Record<string, string>;
}> {
  const contactIds: Record<string, string> = {};
  for (const member of members) {
    const existing = await env.DB.prepare(
      "SELECT id FROM contact WHERE owner_id = ?1 AND contact_user_id = ?2",
    )
      .bind(owner.id, member.id)
      .first<{ id: string }>();
    contactIds[member.id] =
      existing?.id ?? (await insertContactPair(owner.id, member.id)).aToB;
  }
  const created = await createList(env.DB, owner.id, name, Date.now());
  if (!created.ok) {
    throw new Error(`createList refused: ${created.reason}`);
  }
  const set = await setMembers(
    env.DB,
    owner.id,
    created.id,
    Object.values(contactIds),
    Date.now(),
  );
  if (!set.ok) {
    throw new Error(`setMembers refused: ${set.reason}`);
  }
  return { id: created.id, name, contactIds };
}

// A list send held for the web (plan 10-09): the real prepare of the list core, then holdSend. Returns
// the request id and the member count the held request announces. Throws on a refusal so that a suite
// never goes on with a request that was not held.
export async function heldList(
  owner: { id: string },
  listName: string,
  brief: Brief,
  spec: { actions?: readonly string[]; options?: Partial<BriefOptions> } = {},
): Promise<{ pendingId: string; memberCount: number }> {
  const ring = await ringOf();
  const prepared = await prepareListSend(
    { db: env.DB, ring, senderId: owner.id },
    {
      listName,
      brief,
      ...(spec.actions === undefined ? {} : { actions: spec.actions }),
      options: { ...DEFAULT_BRIEF_OPTIONS, ...spec.options },
    },
  );
  if (!prepared.ok) {
    throw new Error(`prepareListSend refused: ${prepared.reason}`);
  }
  const held = await holdSend(env.DB, ring, prepared.list, null, Date.now());
  if (held.kind !== "held") {
    throw new Error(`list not held: ${held.code}`);
  }
  return { pendingId: held.pendingId, memberCount: prepared.memberCount };
}
