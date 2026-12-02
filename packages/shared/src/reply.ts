// Content model of a reply (plan 08-01, decisions C2 and C3). A message is either a brief of six
// fields (canonical form version 1, brief.ts) or a reply: free text of 1 to 8 000 code points
// whose canonical form (version 2) embeds the id of the message it answers, so that the SHA-256
// receipt both sides show covers the link to the parent. The brief rules, canonical form and
// version are untouched: every stored hash stays valid. Erasable TypeScript only (no enum,
// namespace or parameter property): Node type-stripping runs the shared package directly.
import {
  type Brief,
  type BriefRefusal,
  CANON_VERSION,
  canonicalBriefMarkdown,
  codePointLength,
  hasControlCharacter,
  normaliseNewlines,
} from "./brief.ts";

// Bounds of a reply, in Unicode code points (an emoji counts once). Below the context field of a
// brief (12 000): a reply is short by nature and fits two pages of open_message.
export const REPLY_LIMITS = { text: { min: 1, max: 8000 } } as const;

// Stored with every reply (message.canon_v). A change of the layout of canonicalReplyMarkdown
// needs a new value.
export const REPLY_CANON_VERSION = 2;

export interface ReplyContent {
  // The id (msg_...) of the message this reply answers: the only datum of the parent in a reply.
  replyTo: string;
  text: string;
}

export type MessageContent =
  | { kind: "brief"; brief: Brief }
  | { kind: "reply"; reply: ReplyContent };

export type ReplyRefusal = {
  reason: Exclude<BriefRefusal["reason"], "multiline">;
};

// The rule of a brief field applied to the reply text, in the same order of checks: newlines are
// normalised first, then well-formed Unicode, control characters, blank, then the bounds. A
// refusal names a reason only, never the submitted value.
export function validateReply(
  input: string,
): { ok: true; text: string } | { ok: false; refusal: ReplyRefusal } {
  const text = normaliseNewlines(input);
  if (!text.isWellFormed()) {
    return { ok: false, refusal: { reason: "malformed_unicode" } };
  }
  if (hasControlCharacter(text)) {
    return { ok: false, refusal: { reason: "control_character" } };
  }
  if (text.trim().length === 0) {
    return { ok: false, refusal: { reason: "empty" } };
  }
  const length = codePointLength(text);
  const { min, max } = REPLY_LIMITS.text;
  if (length < min) {
    return { ok: false, refusal: { reason: "too_short" } };
  }
  if (length > max) {
    return { ok: false, refusal: { reason: "too_long" } };
  }
  return { ok: true, text };
}

// "# Réponse au message <id>", a blank line, the text, one final LF. LF only, no Unicode
// normalisation. Always starts with "# " like the canonical brief.
export function canonicalReplyMarkdown(content: ReplyContent): string {
  return `# Réponse au message ${content.replyTo}\n\n${normaliseNewlines(content.text)}\n`;
}

export function canonicalContent(content: MessageContent): string {
  return content.kind === "brief"
    ? canonicalBriefMarkdown(content.brief)
    : canonicalReplyMarkdown(content.reply);
}

export function canonVersionOf(content: MessageContent): 1 | 2 {
  return content.kind === "brief" ? CANON_VERSION : REPLY_CANON_VERSION;
}

// The JSON a message seals under its id: today's brief payload byte for byte, or the reply
// payload { v: 2, replyTo, text }.
export function sealedPayloadOf(content: MessageContent): string {
  if (content.kind === "brief") {
    return JSON.stringify({ v: CANON_VERSION, ...content.brief });
  }
  return JSON.stringify({
    v: REPLY_CANON_VERSION,
    replyTo: content.reply.replyTo,
    text: content.reply.text,
  });
}
