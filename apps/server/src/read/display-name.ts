// The only way a name written by another person reaches Claude (plan 04-03, decision R7, UI-SPEC
// D29). A display name is third-party text: it is shown only when it is a short human name, only in
// a sentence that says the sender chose it and that it is not verified, and only after the verified
// e-mail. Anything else is left out; there is never a fallback text in its place.
import { safeLabel } from "../core/resolve-contact.ts";

export const DISPLAY_NAME_MAX_CODE_POINTS = 40;
// Fewer than four space-separated words: a sentence is not a name.
export const DISPLAY_NAME_MAX_WORDS = 3;

// The name when it passes the phase-3 label alphabet (letters, marks, apostrophes, space, dot,
// hyphen), holds at most 40 code points and fewer than 4 words; null otherwise. The alphabet is the
// one of safeLabel and is imported, not copied, so the two cannot drift apart.
export function safeDisplayName(
  name: string | null | undefined,
): string | null {
  if (typeof name !== "string") {
    return null;
  }
  const label = safeLabel(name.normalize("NFC").trim());
  if (label === undefined) {
    return null;
  }
  if ([...label].length > DISPLAY_NAME_MAX_CODE_POINTS) {
    return null;
  }
  const words = label.split(" ").filter((word) => word !== "");
  if (words.length > DISPLAY_NAME_MAX_WORDS) {
    return null;
  }
  return label;
}
