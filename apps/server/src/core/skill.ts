// The skill use case (plan 09-03, decisions E1, S1 and S10 of phase 9). A skill is a message whose
// content is the SKILL.md text. prepareSkill writes nothing: it validates the text with the one
// shared rule (validateSkill), resolves the recipient among the sender's CONFIRMED contacts only
// (the resolver of send_message: contact id, e-mail, name; never an address without an account and
// never an invitation, so there is no « to_email » path), then hands the resolved recipient to the
// shared preparation of the send core (prepareResolved), so the id, the digest, the idempotency and
// the replay of a skill are the ones of every message. The digest is the SHA-256 of the exact
// SKILL.md bytes (the canonical text), the very hash of the file inside the .zip of a later plan.
//
// The rule is checked before the recipient is looked up: a refusal by rule says nothing about who
// is a contact. A refusal for the recipient is one « not_contact » for every kind of non-contact (a
// stranger, an address with a pending invitation, a removed or blocked contact, and a contact who
// ended the relation on their side), so it reveals nothing about the other person's choices.
import { type SkillRefusal, validateSkill } from "@relay/shared";
import {
  type ContactCandidate,
  resolveContacts,
  safeLabel,
} from "./resolve-contact.ts";
import {
  type PreparedSend,
  prepareResolved,
  type SendDeps,
} from "./send-message.ts";

export type SkillPrepareRefusal =
  | { ok: false; reason: "invalid"; refusal: SkillRefusal }
  | { ok: false; reason: "not_contact" | "too_many" | "conflict" }
  // Several contacts match: nothing was written, the caller lists the candidates (at most 5).
  | { ok: false; reason: "ambiguous"; candidates: ContactCandidate[] };

export async function prepareSkill(
  deps: SendDeps,
  input: { to: string; text: string; idempotencyKey?: string },
): Promise<{ ok: true; prepared: PreparedSend } | SkillPrepareRefusal> {
  const validated = validateSkill(input.text);
  if (!validated.ok) {
    return { ok: false, reason: "invalid", refusal: validated.refusal };
  }

  const found = await resolveContacts(deps.db, deps.senderId, input.to);
  if (found.moreMatches) {
    return { ok: false, reason: "too_many" };
  }
  const [recipient, ...others] = found.candidates;
  if (!recipient) {
    return { ok: false, reason: "not_contact" };
  }
  if (others.length > 0) {
    return { ok: false, reason: "ambiguous", candidates: found.candidates };
  }

  // Confirmed on both sides (E1): the resolver reads the sender's own row only, so the other
  // directed row is asked for here. commitSend asks again inside its INSERT (T-09-12).
  const reverse = await deps.db
    .prepare(
      `SELECT 1 AS active FROM contact
        WHERE owner_id = ?1 AND contact_user_id = ?2 AND status = 'active'`,
    )
    .bind(recipient.userId, deps.senderId)
    .first<{ active: number }>();
  if (!reverse) {
    return { ok: false, reason: "not_contact" };
  }

  const prepared = await prepareResolved(
    deps,
    recipient,
    { kind: "skill", skill: { text: validated.skill.text } },
    input.idempotencyKey,
    null,
  );
  return prepared.ok ? prepared : { ok: false, reason: "conflict" };
}

// A contact the person can send a skill to, as the deposit page lists it (plan 09-05, UI-SPEC D142).
export interface SkillRecipient {
  contactId: string;
  email: string;
  // The display name when it is a short human name (safeLabel), else undefined: never a raw name.
  name?: string;
}

// Most contacts a page lists; a book larger than this is cut (the tool path reaches the others).
const SKILL_RECIPIENTS_MAX = 200;

// The caller's contacts that prepareSkill would accept: active on the caller's side AND active on
// the other side (E1), by verified e-mail. The other directed row is read in the same statement, so
// the page never offers a contact that the preparation would refuse as « not a contact ».
export async function listSkillRecipients(
  db: D1Database,
  ownerId: string,
): Promise<SkillRecipient[]> {
  const rows = await db
    .prepare(
      `SELECT c."id" AS contact_id, u."email" AS email, u."name" AS name
         FROM contact c JOIN "user" u ON u."id" = c.contact_user_id
        WHERE c.owner_id = ?1 AND c.status = 'active'
          AND EXISTS (
            SELECT 1 FROM contact r
             WHERE r.owner_id = c.contact_user_id AND r.contact_user_id = c.owner_id
               AND r.status = 'active')
        ORDER BY lower(u."email"), c."id"
        LIMIT ?2`,
    )
    .bind(ownerId, SKILL_RECIPIENTS_MAX)
    .all<{ contact_id: string; email: string; name: string | null }>();
  return rows.results.map((row) => {
    const name = safeLabel(row.name);
    return {
      contactId: row.contact_id,
      email: row.email,
      ...(name === undefined ? {} : { name }),
    };
  });
}
