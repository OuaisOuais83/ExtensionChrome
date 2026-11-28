// Phase-1 spike identity: one fixed account, bound to every Claude the owner connects.
// OAUTH_KV is a global store (not restrictable to the EU, PLAT-04), so grants carry an opaque
// identifier only. The e-mail label is resolved at request time from configuration; phase 2
// swaps this seam for a read of the EU D1 users table.
import { z } from "zod";

const encoder = new TextEncoder();

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

async function sha256(text: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest("SHA-256", encoder.encode(text));
}

// Opaque, stable account identifier: never contains the label itself.
export async function spikeUserId(label: string): Promise<string> {
  const digest = await sha256(`relay-spike:${label.toLowerCase()}`);
  return `spike_${toHex(digest).slice(0, 24)}`;
}

const MIN_ACCESS_CODE_LENGTH = 16;

// Fail-closed: a missing or short expected code refuses every approval.
export async function isAccessCodeValid(
  input: string,
  expected: string | undefined,
): Promise<boolean> {
  if (!expected || expected.length < MIN_ACCESS_CODE_LENGTH) {
    return false;
  }
  const [inputDigest, expectedDigest] = await Promise.all([
    sha256(input),
    sha256(expected),
  ]);
  return crypto.subtle.timingSafeEqual(inputDigest, expectedDigest);
}

// The only shape ever written to grant props (PLAT-04): strict, so an e-mail or any other
// personal datum added by mistake fails at write time and at read time.
export const SpikePropsSchema = z.strictObject({
  userId: z.string().regex(/^spike_[0-9a-f]{24}$/),
  authorizedAt: z.iso.datetime(),
});

export type SpikeProps = z.infer<typeof SpikePropsSchema>;

export interface SpikeAccount {
  userId: string;
  label: string;
}

// Returns the label only when the stored opaque id matches the configured account.
export async function resolveSpikeAccount(
  env: Pick<Env, "SPIKE_ACCOUNT_EMAIL">,
  userId: string,
): Promise<SpikeAccount | null> {
  const expected = await spikeUserId(env.SPIKE_ACCOUNT_EMAIL);
  return userId === expected
    ? { userId, label: env.SPIKE_ACCOUNT_EMAIL }
    : null;
}
