// Open-redirect guard for the `next` value carried by the sign-in pages (research Pitfall 4).
// Only a short list of in-service destinations is accepted; the redirect is rebuilt from the
// validated string, never from raw input.
//
// Allow-list (UI-SPEC D6 route names): the consent URL with its query, the connected-Claudes
// page, the install guide and the welcome step.
const ALLOWED = /^\/(?:authorize\?|appareils$|installer$|bienvenue$)/;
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
