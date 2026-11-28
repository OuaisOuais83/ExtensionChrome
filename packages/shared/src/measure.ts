export interface TextMeasurement {
  /** Unicode code points: what a person calls "characters". */
  codePoints: number;
  /** String length in UTF-16 code units (emoji count twice). */
  utf16Length: number;
  utf8Bytes: number;
  /** Newline count plus one. */
  lines: number;
  /** SHA-256 of the UTF-8 bytes, 64 lowercase hex characters. */
  sha256: string;
}

function toHex(bytes: Uint8Array): string {
  let hex = "";
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

// Pure measurement: the text itself is never returned, so callers can report it safely.
export async function measureText(text: string): Promise<TextMeasurement> {
  const utf8 = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", utf8);
  let codePoints = 0;
  for (const _ of text) {
    codePoints += 1;
  }
  let lines = 1;
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) === 10) {
      lines += 1;
    }
  }
  return {
    codePoints,
    utf16Length: text.length,
    utf8Bytes: utf8.byteLength,
    lines,
    sha256: toHex(new Uint8Array(digest)),
  };
}
