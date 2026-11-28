// Spike instrument: does a Claude surface auto-load an image returned by a tool, and from where?
// The probe row holds counters and timestamps only. The origin of a fetch is reduced to one
// boolean class (Anthropic egress or not): no address, no header and no client identity is kept.

export interface ProbeRow {
  probe_id: string;
  created_at: number;
  hits_anthropic: number;
  hits_other: number;
  first_hit_at: number | null;
  last_hit_at: number | null;
}

export const PROBE_ID_PATTERN = /^[0-9a-f]{32}$/;

// Anthropic's documented egress range: 160.79.104.0/21 (160.79.104.0 to 160.79.111.255).
const ANTHROPIC_NETWORK = [160, 79, 104, 0] as const;
const ANTHROPIC_PREFIX_BITS = 21;

function parseIpv4(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) {
    return null;
  }
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) {
      return null;
    }
    const octet = Number(part);
    if (octet > 255) {
      return null;
    }
    value = value * 256 + octet;
  }
  return value;
}

const ANTHROPIC_BASE = parseIpv4(ANTHROPIC_NETWORK.join(".")) as number;
const ANTHROPIC_BLOCK_SIZE = 2 ** (32 - ANTHROPIC_PREFIX_BITS);

// Anything that is not a dotted IPv4 inside the /21 (IPv6, missing or malformed) is "other".
export function isAnthropicEgress(ip: string | null | undefined): boolean {
  if (!ip) {
    return false;
  }
  const value = parseIpv4(ip.trim());
  if (value === null) {
    return false;
  }
  return (
    value >= ANTHROPIC_BASE && value < ANTHROPIC_BASE + ANTHROPIC_BLOCK_SIZE
  );
}

function randomHex(byteLength: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

export async function createProbe(db: D1Database): Promise<string> {
  const probeId = randomHex(16);
  await db
    .prepare("INSERT INTO image_probe (probe_id, created_at) VALUES (?1, ?2)")
    .bind(probeId, Date.now())
    .run();
  return probeId;
}

// One UPDATE, never an INSERT: an unknown id changes nothing.
export async function recordHit(
  db: D1Database,
  probeId: string,
  fromAnthropic: boolean,
): Promise<void> {
  const now = Date.now();
  const statement = fromAnthropic
    ? "UPDATE image_probe SET hits_anthropic = hits_anthropic + 1, first_hit_at = COALESCE(first_hit_at, ?2), last_hit_at = ?2 WHERE probe_id = ?1"
    : "UPDATE image_probe SET hits_other = hits_other + 1, first_hit_at = COALESCE(first_hit_at, ?2), last_hit_at = ?2 WHERE probe_id = ?1";
  await db.prepare(statement).bind(probeId, now).run();
}

export async function getProbe(
  db: D1Database,
  probeId: string,
): Promise<ProbeRow | null> {
  return db
    .prepare(
      "SELECT probe_id, created_at, hits_anthropic, hits_other, first_hit_at, last_hit_at FROM image_probe WHERE probe_id = ?1",
    )
    .bind(probeId)
    .first<ProbeRow>();
}
