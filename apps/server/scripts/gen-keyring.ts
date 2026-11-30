// Generator and rotation helper for the Vault master keyring (VAULT_KEYRING, plan 03-09).
//
// THE OUTPUT IS A SECRET. This script never writes a file: it prints to standard output only.
// Pipe it straight to `wrangler secret put VAULT_KEYRING` or into a password manager, never into
// a file of the repository and never into a shared terminal log.
//
//   node apps/server/scripts/gen-keyring.ts                       new keyring, one key
//   node apps/server/scripts/gen-keyring.ts --rotate  < saved     add a key and make it current
//   node apps/server/scripts/gen-keyring.ts --remove <kid> < saved  drop a key (not the current one)
//
// The keyring on standard input is validated before anything is printed; on invalid input the
// script exits non-zero with "Trousseau invalide." on standard error and never echoes the input.
// Run by Node 22 type stripping (erasable TypeScript only). Procedure: 03-VAULT-RUNBOOK.md.
import { randomBytes } from "node:crypto";

const KEY_ID = /^[a-z0-9]{1,16}$/;
const KEY_VALUE = /^[A-Za-z0-9_-]{43}$/;

interface Keyring {
  current: string;
  keys: Record<string, string>;
}

function invalid(): never {
  process.stderr.write("Trousseau invalide.\n");
  process.exit(1);
}

function newKeyId(taken: ReadonlySet<string>): string {
  const day = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  for (;;) {
    const kid = `k${day}${randomBytes(2).toString("hex")}`;
    if (!taken.has(kid)) {
      return kid;
    }
  }
}

function newKeyValue(): string {
  return randomBytes(32).toString("base64url");
}

// Read as a stream: a synchronous read of a pipe that is still empty fails with EAGAIN.
async function readKeyring(): Promise<Keyring> {
  if (process.stdin.isTTY) {
    return invalid();
  }
  let parsed: unknown;
  try {
    let text = "";
    process.stdin.setEncoding("utf8");
    for await (const chunk of process.stdin) {
      text += chunk;
    }
    parsed = JSON.parse(text);
  } catch {
    return invalid();
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return invalid();
  }
  const record = parsed as Record<string, unknown>;
  const names = Object.keys(record).sort();
  const keys = record.keys;
  if (
    names.join(",") !== "current,keys" ||
    typeof record.current !== "string" ||
    !KEY_ID.test(record.current) ||
    typeof keys !== "object" ||
    keys === null ||
    Array.isArray(keys)
  ) {
    return invalid();
  }
  const entries = Object.entries(keys as Record<string, unknown>);
  if (
    entries.length === 0 ||
    !entries.every(
      ([kid, value]) =>
        KEY_ID.test(kid) &&
        typeof value === "string" &&
        KEY_VALUE.test(value) &&
        Buffer.from(value, "base64url").length === 32,
    ) ||
    !Object.hasOwn(keys, record.current)
  ) {
    return invalid();
  }
  return {
    current: record.current,
    keys: Object.fromEntries(entries) as Record<string, string>,
  };
}

function print(ring: Keyring): void {
  process.stdout.write(`${JSON.stringify(ring)}\n`);
}

process.stdout.on("error", () => process.exit(1));

const [mode, argument, ...extra] = process.argv.slice(2);

if (mode === undefined) {
  const kid = newKeyId(new Set());
  print({ current: kid, keys: { [kid]: newKeyValue() } });
} else if (mode === "--rotate" && argument === undefined) {
  const ring = await readKeyring();
  const kid = newKeyId(new Set(Object.keys(ring.keys)));
  print({ current: kid, keys: { ...ring.keys, [kid]: newKeyValue() } });
} else if (
  mode === "--remove" &&
  argument !== undefined &&
  extra.length === 0
) {
  const ring = await readKeyring();
  if (argument === ring.current) {
    process.stderr.write("Impossible de retirer la clé courante.\n");
    process.exit(1);
  }
  if (!Object.hasOwn(ring.keys, argument)) {
    process.stderr.write("Clé inconnue dans ce trousseau.\n");
    process.exit(1);
  }
  const { [argument]: _removed, ...kept } = ring.keys;
  print({ current: ring.current, keys: kept });
} else {
  process.stderr.write(
    "Usage : gen-keyring.ts [--rotate | --remove <kid>] (trousseau sur l'entrée standard pour les options)\n",
  );
  process.exit(2);
}
