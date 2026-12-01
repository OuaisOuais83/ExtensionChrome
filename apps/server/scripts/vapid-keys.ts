// One-time VAPID key pair for the browser notifications (phase 04.1, decision N9).
//
// THE PAIR IS A SECRET AND IT IS BOUND TO EVERY SUBSCRIPTION. A new pair makes every browser that
// enabled notifications stop receiving them until its owner enables them again, so the pair is set
// once at the first deploy of the phase and never regenerated (research Pitfall 5).
//
//   node apps/server/scripts/vapid-keys.ts              same as --dry-run
//   node apps/server/scripts/vapid-keys.ts --dry-run    generate a pair, prove it, print two lengths only
//   node apps/server/scripts/vapid-keys.ts --put        set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY on the
//                                                       Worker through `wrangler secret put` (value on stdin)
//
// This script never prints a key and never writes one to disk. --put refuses ("already set, nothing
// changed", exit 0) when either name is already listed on the Worker, and exits non-zero on any
// failure of wrangler. Run by Node 22 type stripping (erasable TypeScript only).
//
// VAPID_KEYS_WRANGLER, when set, names the wrangler executable to run instead of
// `pnpm --filter @relay/server exec wrangler` (a seam for tests with a fake executable).
import { spawn } from "node:child_process";
import { webcrypto } from "node:crypto";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const PUBLIC_NAME = "VAPID_PUBLIC_KEY";
const PRIVATE_NAME = "VAPID_PRIVATE_KEY";
const PUBLIC_LENGTH = 87; // 65 raw bytes of the uncompressed P-256 point, base64url
const PRIVATE_LENGTH = 43; // 32 bytes of the private scalar d, base64url

const { subtle } = webcrypto;
const SERVER_DIR = dirname(dirname(fileURLToPath(import.meta.url)));

interface Pair {
  publicKey: string;
  privateKey: string;
}

function fail(message: string, code = 1): never {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

function base64url(bytes: ArrayBuffer): string {
  return Buffer.from(bytes).toString("base64url");
}

// Generates an extractable P-256 pair, exports it in the two shapes the Worker reads (raw public
// point, private scalar d) and proves the exported material by a sign and verify round trip.
async function generatePair(): Promise<Pair> {
  const generated = await subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const raw = await subtle.exportKey("raw", generated.publicKey);
  const jwk = await subtle.exportKey("jwk", generated.privateKey);
  const publicKey = base64url(raw);
  const privateKey = jwk.d;
  if (
    typeof privateKey !== "string" ||
    typeof jwk.x !== "string" ||
    typeof jwk.y !== "string" ||
    publicKey.length !== PUBLIC_LENGTH ||
    privateKey.length !== PRIVATE_LENGTH
  ) {
    fail("Paire VAPID invalide.");
  }
  // Rebuild both keys from the exported strings only, as the Worker does.
  const signer = await subtle.importKey(
    "jwk",
    { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, d: privateKey },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const verifier = await subtle.importKey(
    "raw",
    Buffer.from(publicKey, "base64url"),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  const data = new TextEncoder().encode("vapid-round-trip");
  const signature = await subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    signer,
    data,
  );
  const proven = await subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    verifier,
    signature,
    data,
  );
  if (!proven) {
    fail("Paire VAPID invalide.");
  }
  return { publicKey, privateKey };
}

interface Run {
  code: number;
  stdout: string;
  stderr: string;
}

function wranglerCommand(args: string[]): { command: string; args: string[] } {
  const custom = process.env.VAPID_KEYS_WRANGLER;
  if (custom !== undefined && custom !== "") {
    return { command: custom, args };
  }
  return {
    command: "pnpm",
    args: ["--filter", "@relay/server", "exec", "wrangler", ...args],
  };
}

// Runs wrangler without a shell, so no value ever reaches an argument list. The value, when there
// is one, is written to the child's standard input.
function runWrangler(args: string[], input?: string): Promise<Run> {
  const target = wranglerCommand(args);
  return new Promise((resolve) => {
    const child = spawn(target.command, target.args, {
      cwd: SERVER_DIR,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.stdin.on("error", () => {
      // The child may exit before reading its input: the exit code tells.
    });
    child.on("error", (error) => {
      resolve({ code: 127, stdout, stderr: `${stderr}${error.message}` });
    });
    child.on("close", (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
    child.stdin.end(input === undefined ? undefined : `${input}\n`);
  });
}

// Names of the secrets listed by `wrangler secret list --format json`; when the output is not
// JSON (older or pretty output), every whole word of the output counts as a candidate name.
function listedNames(output: string): Set<string> {
  const names = new Set<string>();
  try {
    const parsed: unknown = JSON.parse(output);
    if (Array.isArray(parsed)) {
      for (const entry of parsed) {
        if (
          typeof entry === "object" &&
          entry !== null &&
          typeof (entry as { name?: unknown }).name === "string"
        ) {
          names.add((entry as { name: string }).name);
        }
      }
      return names;
    }
  } catch {
    // Not JSON: fall through to the plain scan.
  }
  for (const word of output.match(/[A-Za-z0-9_]+/g) ?? []) {
    names.add(word);
  }
  return names;
}

function redact(text: string, pair: Pair): string {
  return text
    .replaceAll(pair.privateKey, "[masquée]")
    .replaceAll(pair.publicKey, "[masquée]");
}

async function put(): Promise<void> {
  const listing = await runWrangler(["secret", "list", "--format", "json"]);
  if (listing.code !== 0) {
    fail(
      `Impossible de lister les secrets du Worker (wrangler a quitté avec le code ${listing.code}). Rien n'a été changé.`,
    );
  }
  const names = listedNames(listing.stdout);
  if (names.has(PUBLIC_NAME) || names.has(PRIVATE_NAME)) {
    process.stdout.write("already set, nothing changed\n");
    return;
  }
  const pair = await generatePair();
  const first = await runWrangler(
    ["secret", "put", PUBLIC_NAME],
    pair.publicKey,
  );
  if (first.code !== 0) {
    fail(
      `Échec de ${PUBLIC_NAME} (code ${first.code}), aucune clé posée.\n${redact(first.stderr, pair).trim()}`,
    );
  }
  const second = await runWrangler(
    ["secret", "put", PRIVATE_NAME],
    pair.privateKey,
  );
  if (second.code !== 0) {
    fail(
      `Échec de ${PRIVATE_NAME} (code ${second.code}) : ${PUBLIC_NAME} est posée seule. Supprimez-la avec « wrangler secret delete ${PUBLIC_NAME} » avant de relancer, sinon ce script refusera de continuer.\n${redact(second.stderr, pair).trim()}`,
    );
  }
  process.stdout.write(`${PUBLIC_NAME} and ${PRIVATE_NAME} set\n`);
}

process.stdout.on("error", () => process.exit(1));

const [mode, ...extra] = process.argv.slice(2);

if ((mode === undefined || mode === "--dry-run") && extra.length === 0) {
  const pair = await generatePair();
  process.stdout.write(
    `VAPID pair ok: public ${pair.publicKey.length}, private ${pair.privateKey.length} characters\n`,
  );
} else if (mode === "--put" && extra.length === 0) {
  await put();
} else {
  fail("Usage : vapid-keys.ts [--dry-run | --put]", 2);
}
