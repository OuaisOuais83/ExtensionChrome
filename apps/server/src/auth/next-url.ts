// Open-redirect guard for the `next` value carried by the sign-in pages (research Pitfall 4).
// Only a short list of in-service destinations is accepted; the redirect is rebuilt from the
// validated string, never from raw input.
//
// Allow-list (UI-SPEC D6 route names): the consent URL with its query, the connected-Claudes
// page, the install guide and the welcome step. Phase 3 adds the destinations an e-mail or a
// shared link leads to: the contacts and messages pages, one message (msg_ + 22 characters), one
// invitation (43-character token) and one answered request (inv_ + 22 characters). Each one is
// anchored with its exact identifier format, so no suffix, query or sub-page can ride along.
// Phase 4 adds the two destinations a held send leads to: its confirmation page (the 32 lowercase
// hexadecimal characters of the request id) and the list of held sends. Phase 04.1 adds the
// notifications settings page (the exact path, no sub-page, no query). Phase 5 adds the sender's
// pages and the pages of one contact: the list of sent messages, one sent message (msg_ + 22) and
// its recall confirmation, one contact (ct_ + 22) and its delete and block confirmations; each
// page takes only the action words it has. Phase 6 adds the three destinations an invitation leads
// to: the invited person's page (/i/ + the 40 lowercase hexadecimal characters of the link token),
// the new contact's first steps (/premiers-pas/ + 32 lowercase hexadecimal characters) and the
// sender's share page (/partager/ + 32 lowercase hexadecimal characters, no sub-page, no query).
// Phase 9 adds the list of the received skills (/skills), the skill deposit page (/skills/envoyer) and
// one installed skill (/skills/ + sk_ + 22 characters), each the exact path: no sub-page such as the
// archive, no query. Plan 09-09 adds the withdrawal confirmation of a skill
// (/envois/ + msg_ + 22 characters + /retirer), the exact path.
// Phase 10 (plan 10-08) adds the send lists page (/listes), one list (/listes/ + ls_ + 22 characters)
// and the web composer (/briefs/nouveau), each the exact path: no sub-page (the member, rename and
// delete routes), no query, no trailing slash.
// Nothing else is added.
const ID = "[A-Za-z0-9_-]";
const ALLOWED = new RegExp(
  `^/(?:authorize\\?|appareils$|installer$|bienvenue$|contacts$|messages$|messages/msg_${ID}{22}$|invitations/${ID}{43}$|contacts/demandes/inv_${ID}{22}$|confirmer/[0-9a-f]{32}$|envois-en-attente$|notifications$|envois$|envois/msg_${ID}{22}$|envois/msg_${ID}{22}/rappeler$|envois/msg_${ID}{22}/retirer$|contacts/ct_${ID}{22}$|contacts/ct_${ID}{22}/supprimer$|contacts/ct_${ID}{22}/bloquer$|i/[0-9a-f]{40}$|premiers-pas/[0-9a-f]{32}$|partager/[0-9a-f]{32}$|skills$|skills/envoyer$|skills/sk_${ID}{22}$|listes$|listes/ls_${ID}{22}$|briefs/nouveau$)`,
);
const BACKSLASH = /\\/;
const ENCODED_SLASH_OR_BACKSLASH = /%2f|%5c/i;
const MAX_LENGTH = 2048;

export const DEFAULT_NEXT = "/installer";

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

// The characters that could turn the path into a protocol-relative or host-changing URL are
// refused in the path part. The query of /authorize legitimately carries URL-encoded slashes
// (redirect_uri, resource, a CIMD client_id), so those are only refused before the "?".
export function safeNext(value: unknown, fallback = DEFAULT_NEXT): string {
  if (typeof value !== "string" || value.length > MAX_LENGTH) {
    return fallback;
  }
  if (!ALLOWED.test(value) || hasControlCharacter(value)) {
    return fallback;
  }
  if (BACKSLASH.test(value)) {
    return fallback;
  }
  const queryStart = value.indexOf("?");
  const path = queryStart === -1 ? value : value.slice(0, queryStart);
  if (path.includes("//") || ENCODED_SLASH_OR_BACKSLASH.test(path)) {
    return fallback;
  }
  return value;
}
