// The backup code of an invitation (plan 06-05, UI-SPEC P39, D63, « Field — variant invite-code »):
// a link that does not open is recovered with the 12-character code, which reveals nothing more
// than the link does. One uniform error for every code that opens nothing, a per-IP limit taken
// before the lookup, and the field in regular Geist. Large HTML strings are compared as booleans.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { INVITE_LIMITS } from "../src/core/invite/config.ts";
import {
  deriveLink,
  inviteKeys,
  sha256Hex,
} from "../src/core/invite/crypto.ts";
import { BASE } from "./helpers/oauth-flow.ts";
import { accountWithClaude, type ClaudeAccount } from "./helpers/phase3.ts";
import { type Person, person } from "./helpers/phase3-journey.ts";
import { tableSnapshot } from "./helpers/phase4.ts";
import {
  allTables,
  inviteByTool,
  type SeedOptions,
  seedInvitation,
} from "./helpers/phase6.ts";
import { decode, freshEmail, freshIp, h1Of, post } from "./helpers/signin.ts";

const TITLE = `Code d'invitation — ${env.PRODUCT_NAME}`;
const MALFORMED =
  "Le code comporte 12 caractères, lettres et chiffres. Vérifiez-le, par exemple ABCD-EFGH-JKMN.";
const UNKNOWN =
  "Ce code ne correspond à aucune invitation en cours. Vérifiez-le auprès de la personne qui vous l'a donné, ou demandez-lui un nouveau lien.";
const RATE_LIMITED =
  "Trop d'essais pour le moment. Patientez une minute avant de réessayer.";
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function randomCode(): string {
  return [...crypto.getRandomValues(new Uint8Array(12))]
    .map((byte) => ALPHABET[byte % 32])
    .join("");
}

function ruleOf(css: string, selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("}", start));
}

// An invitation row whose backup code is known to the test: the code hash is replaced by the hash
// of a code of the test's choosing. The link the page derives is the one of the row's id.
async function seedWithCode(
  options: SeedOptions & { code?: string },
): Promise<{ id: string; code: string; token: string }> {
  const code = options.code ?? randomCode();
  const seeded = await seedInvitation(options);
  await env.DB.prepare(
    "UPDATE brief_invitation SET code_hash = ?1 WHERE id = ?2",
  )
    .bind(await sha256Hex(code), seeded.id)
    .run();
  const keys = await inviteKeys(env.INVITATION_SECRET);
  const derived = await deriveLink(keys.linkKey, seeded.id, 0);
  return { id: seeded.id, code, token: derived.token };
}

// Every table but the rate buckets, which the per-IP limit writes on purpose.
async function dataTables(): Promise<string[]> {
  return (await allTables()).filter((table) => table !== "rate_bucket");
}

async function submit(
  code: string,
  options: { ip?: string; withOrigin?: boolean } = {},
): Promise<{
  status: number;
  html: string;
  wait: string | null;
  location: string | null;
}> {
  const response = await post(
    "/invitation",
    { code },
    { ip: options.ip ?? freshIp(), withOrigin: options.withOrigin },
  );
  return {
    status: response.status,
    html: await response.text(),
    wait: response.headers.get("Retry-After"),
    location: response.headers.get("Location"),
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("the backup code page (P39)", { timeout: 90_000 }, () => {
  let sender: Person;
  let tables: string[];

  beforeAll(async () => {
    sender = await person("code-a", "Alice Code");
    tables = await dataTables();
  });

  it("shows the page with the code field, the link-page headers and no write", async () => {
    const before = await tableSnapshot(tables);
    const response = await SELF.fetch(`${BASE}/invitation`, {
      redirect: "manual",
    });
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("Ouvrir une invitation avec un code");
    expect(html).toContain(`<title>${TITLE.replace("'", "&#39;")}</title>`);
    expect(response.headers.get("Cache-Control")).toBe(
      "no-store, no-transform",
    );
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(response.headers.get("X-Frame-Options")).toBe("DENY");
    const text = decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
    expect(text).toContain(
      "Si le lien reçu ne s'ouvre pas, saisissez le code de secours que la personne vous a donné.",
    );
    expect(text).toContain("Code d'invitation");
    expect(text).toContain("12 caractères, avec ou sans tirets.");
    expect(text).toContain("Ouvrir l'invitation");
    const input = /<input[^>]*name="code"[^>]*>/.exec(html)?.[0] ?? "";
    for (const attribute of [
      'class="input input--invite-code"',
      'type="text"',
      'inputmode="text"',
      'autocapitalize="characters"',
      'autocomplete="off"',
      'spellcheck="false"',
      'maxlength="16"',
      'placeholder="ABCD-EFGH-JKMN"',
      "required",
    ]) {
      expect(input, attribute).toContain(attribute);
    }
    expect(html.match(/btn--primary/g)?.length).toBe(1);
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });

  it("opens the link of a real invitation with its code, however it is written", async () => {
    const alice: ClaudeAccount = await accountWithClaude(
      "code-real",
      "Alice Réelle",
    );
    const invited = await inviteByTool(alice, freshEmail("code-invitee"));
    const spaced = invited.code.toLowerCase().replaceAll("-", " ");
    for (const typed of [
      invited.code,
      invited.code.replaceAll("-", ""),
      invited.code.toLowerCase(),
      `  ${spaced}  `,
    ]) {
      const result = await submit(typed);
      expect(result.status, typed).toBe(303);
      expect(result.location, typed).toBe(`/i/${invited.token}`);
    }
    const landing = await SELF.fetch(`${BASE}/i/${invited.token}`, {
      redirect: "manual",
    });
    expect(landing.status).toBe(200);
  });

  it("reads I and L as 1 and O as 0, and ignores dashes and spaces", async () => {
    const code = "AB0C-D1FG-HJ10".replaceAll("-", "");
    const seeded = await seedWithCode({ senderId: sender.id, code });
    for (const typed of [
      "AB0C-D1FG-HJ10",
      "abOc dIfg hjIo",
      "AB0C D1FG HJ1O",
      "ABOCDLFGHJLO",
    ]) {
      const result = await submit(typed);
      expect(result.status, typed).toBe(303);
      expect(result.location, typed).toBe(`/i/${seeded.token}`);
    }
  });

  it("refuses a POST without a same-origin header", async () => {
    const before = await tableSnapshot(tables);
    const result = await submit("ABCD-EFGH-JKMN", { withOrigin: false });
    expect(result.status).toBe(403);
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });

  it("answers 400 with the field error and a focused summary for a code of the wrong shape", async () => {
    const before = await tableSnapshot(tables);
    for (const typed of [
      "ABC",
      "",
      "ABCD-EFGH-JKMNP",
      "ABCD-EFGH-JKMU",
      "ABCD EFGH JKM!",
    ]) {
      const result = await submit(typed);
      expect(result.status, typed).toBe(400);
      expect(h1Of(result.html)).toBe("Ouvrir une invitation avec un code");
      const text = decode(result.html.replace(/<[^>]+>/g, " ")).replace(
        /\s+/g,
        " ",
      );
      expect(text).toContain(MALFORMED);
      expect(
        /id="resume-erreurs"[^>]*autofocus|autofocus[^>]*id="resume-erreurs"/.test(
          result.html,
        ),
      ).toBe(true);
      expect(result.html).toContain('id="code-err"');
      expect(result.html).toContain('aria-invalid="true"');
    }
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });

  it("answers one identical error for an unknown, expired, declined, reported, claimed or inert code", async () => {
    const now = Date.now();
    const unknown = randomCode();
    const declined = await seedWithCode({
      senderId: sender.id,
      state: "declined",
    });
    const reported = await seedWithCode({
      senderId: sender.id,
      state: "reported",
    });
    const claimed = await seedWithCode({
      senderId: sender.id,
      state: "claimed",
    });
    const inert = await seedWithCode({ senderId: sender.id, inert: 1 });
    const expiring = await seedWithCode({
      senderId: sender.id,
      expiresAt: now + 120_000,
    });
    // A pending, open, valid invitation, as the control that the others differ from.
    const open = await seedWithCode({ senderId: sender.id });
    expect((await submit(open.code)).status).toBe(303);

    const before = await tableSnapshot(tables);
    const results: { name: string; status: number; html: string }[] = [];
    for (const [name, code] of [
      ["unknown", unknown],
      ["declined", declined.code],
      ["reported", reported.code],
      ["claimed", claimed.code],
      ["inert", inert.code],
    ] as const) {
      const result = await submit(code);
      results.push({ name, status: result.status, html: result.html });
    }
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now + 240_000);
    const late = await submit(expiring.code);
    vi.useRealTimers();
    results.push({ name: "expired", status: late.status, html: late.html });

    const first = results[0];
    expect(first?.status).toBe(400);
    expect(decode(first?.html ?? "")).toContain(UNKNOWN);
    expect(
      results
        .filter((entry) => entry.status !== 400 || entry.html !== first?.html)
        .map((entry) => entry.name),
    ).toEqual([]);
    // Nothing typed is echoed, so the bodies can be identical.
    expect((first?.html ?? "").includes(unknown)).toBe(false);
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });

  it("answers 429 with Retry-After on the eleventh attempt of one address in a minute, before any lookup", async () => {
    const open = await seedWithCode({ senderId: sender.id });
    const minute = Math.floor(Date.now() / 60_000) * 60_000;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(minute + 1000);
    const ip = "203.0.113.91";
    for (let attempt = 1; attempt <= INVITE_LIMITS.ipPerMinute; attempt += 1) {
      const result = await submit("ABC", { ip });
      expect(result.status).toBe(400);
    }
    // The eleventh carries a code that would open: the limit is taken first.
    const eleventh = await submit(open.code, { ip });
    expect(eleventh.status).toBe(429);
    expect(eleventh.location).toBeNull();
    expect(Number(eleventh.wait)).toBeGreaterThanOrEqual(1);
    expect(Number(eleventh.wait)).toBeLessThanOrEqual(60);
    expect(decode(eleventh.html)).toContain(RATE_LIMITED);
    expect(h1Of(eleventh.html)).toBe("Ouvrir une invitation avec un code");
    // Another address is not limited; a new minute opens a new window.
    expect((await submit(open.code, { ip: "203.0.113.92" })).status).toBe(303);
    vi.setSystemTime(minute + 61_000);
    expect((await submit(open.code, { ip })).status).toBe(303);
    // The bucket holds a digest, never the address.
    const keys = await env.DB.prepare(
      "SELECT key FROM rate_bucket WHERE key LIKE 'inv_ip:%'",
    ).all<{ key: string }>();
    for (const { key } of keys.results) {
      expect(/^inv_ip:[0-9a-f]{32}$/.test(key)).toBe(true);
    }
  });
});

describe("the invite-code field in the stylesheet", () => {
  it("is regular Geist at the Heading size, tabular, spaced 0.1em, upper case and without a pixel literal", async () => {
    const response = await SELF.fetch(`${BASE}/assets/relay.css`);
    expect(response.status).toBe(200);
    const css = await response.text();
    const rule = ruleOf(css, ".input--invite-code");
    expect(rule).toContain("font-family: var(--font-sans)");
    expect(rule).toContain("font-size: var(--text-lg)");
    expect(rule).toContain("font-weight: var(--weight-regular)");
    expect(rule).toContain("font-variant-numeric: tabular-nums");
    expect(rule).toContain("letter-spacing: 0.1em");
    expect(rule).toContain("text-transform: uppercase");
    expect(/\d\s*px\b/.test(rule)).toBe(false);
    expect(rule.includes("calc(")).toBe(false);
    expect(rule.includes("font-mono")).toBe(false);
    expect(ruleOf(css, ".input--invite-code:focus")).toContain(
      "border-color: var(--color-accent)",
    );
  });
});
