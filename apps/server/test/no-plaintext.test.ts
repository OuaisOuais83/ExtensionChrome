// Success criterion 5 of phase 3 (plan 03-09, SEC-01): a canary placed in every field of a brief
// that goes through the whole journey (contact by link, send from Claude, e-mail, acceptance,
// reading, download) exists nowhere at rest, in a log line, in an e-mail or in KV, yet it is
// on the recipient's page and in the file they download.
//
// Everything goes through the real routes and tools; no contact or message is inserted by hand.
// The dump enumerates the tables at run time, so a table added later is covered without an edit.
// Each scan has a positive control, so a scan that cannot see anything cannot pass.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { testOutbox } from "../src/email/sender.ts";
import {
  BASE,
  type ConsoleCapture,
  captureConsole,
  signInTestUser,
} from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  sampleBrief,
} from "./helpers/phase3.ts";
import { decode, freshEmail, page, post } from "./helpers/signin.ts";

const SUFFIX = [...crypto.getRandomValues(new Uint8Array(6))]
  .map((byte) => byte.toString(16).padStart(2, "0"))
  .join("");
const CANARY = `CANARY-03-NOPLAIN-${SUFFIX}`;
const NAME_A = "Alma Nomsecret";
const NAME_B = "Basile Nomsecret";

interface Person {
  id: string;
  email: string;
  name: string;
  cookie: string;
}

async function userId(email: string): Promise<string> {
  const row = await env.DB.prepare('SELECT "id" FROM "user" WHERE "email" = ?1')
    .bind(email)
    .first<{ id: string }>();
  if (!row) {
    throw new Error("account not created");
  }
  return row.id;
}

async function person(prefix: string, name: string): Promise<Person> {
  const email = freshEmail(prefix);
  const cookie = await signInTestUser(email, name);
  return { id: await userId(email), email, name, cookie };
}

interface Column {
  name: string;
  type: string;
}

function quoted(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

async function tables(): Promise<string[]> {
  const rows = await env.DB.prepare(
    `SELECT name FROM sqlite_master
      WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\'
      ORDER BY name`,
  ).all<{ name: string }>();
  return rows.results.map((row) => row.name);
}

// Columns that can hold bytes are searched byte for byte (instr over a BLOB), every other column
// through the JSON of its rows. A column of type ANY or without a type goes through both.
function holdsBytes(column: Column): boolean {
  return ["BLOB", "ANY", ""].includes(column.type.toUpperCase());
}

function holdsText(column: Column): boolean {
  return column.type.toUpperCase() !== "BLOB";
}

// Where each needle is found: "table (rows)" for text columns, "table.column (bytes)" for BLOBs.
async function scanDatabase(
  needles: Record<string, string>,
): Promise<string[]> {
  const hits: string[] = [];
  for (const table of await tables()) {
    const info = await env.DB.prepare(
      `PRAGMA table_info(${quoted(table)})`,
    ).all<Column>();
    const columns = info.results;
    const textColumns = columns.filter(holdsText);
    if (textColumns.length > 0) {
      const rows = await env.DB.prepare(
        `SELECT ${textColumns.map((column) => quoted(column.name)).join(", ")} FROM ${quoted(table)}`,
      ).all();
      const json = JSON.stringify(rows.results);
      for (const [label, needle] of Object.entries(needles)) {
        if (json.includes(needle)) {
          hits.push(`${table} (rows): ${label}`);
        }
      }
    }
    for (const column of columns.filter(holdsBytes)) {
      for (const [label, needle] of Object.entries(needles)) {
        const found = await env.DB.prepare(
          `SELECT count(*) AS n FROM ${quoted(table)}
            WHERE instr(${quoted(column.name)}, CAST(?1 AS BLOB)) > 0`,
        )
          .bind(needle)
          .first<{ n: number }>();
        if ((found?.n ?? 0) > 0) {
          hits.push(`${table}.${column.name} (bytes): ${label}`);
        }
      }
    }
  }
  return hits;
}

async function dumpKv(): Promise<string> {
  const parts: string[] = [];
  let cursor: string | undefined;
  do {
    const listed = await env.OAUTH_KV.list({ cursor });
    for (const key of listed.keys) {
      parts.push(key.name, JSON.stringify(key.metadata ?? null));
      parts.push((await env.OAUTH_KV.get(key.name)) ?? "");
    }
    cursor = listed.list_complete ? undefined : listed.cursor;
  } while (cursor);
  return parts.join("\n");
}

function outboxText(addresses: string[]): string {
  return testOutbox()
    .filter((mail) => addresses.includes(mail.to))
    .map((mail) => `${mail.to}\n${mail.subject}\n${mail.text}\n${mail.html}`)
    .join("\n----\n");
}

describe("success criterion 5: no plaintext at rest, in logs, in e-mails or in KV", () => {
  let alice: ClaudeAccount;
  let bruno: Person;
  let capture: ConsoleCapture;
  let rawToken = "";
  let ticket = "";
  let messageId = "";
  let readingHtml = "";
  let downloaded = "";

  beforeAll(async () => {
    capture = captureConsole();
    // The two people sign in and name themselves.
    alice = await accountWithClaude("noplain-a", NAME_A);
    bruno = await person("noplain-b", NAME_B);

    // A creates a link and reads it once; the raw token is only in what the page shows.
    const created = await post(
      "/contacts/invitations",
      {},
      { cookie: alice.cookie },
    );
    const location = created.headers.get("Location") ?? "";
    ticket = location.slice("/contacts/invitations/lien/".length);
    const shown = await page(location, alice.cookie);
    const link =
      /<code class="cmd" tabindex="0"(?: id="[a-z-]+")?>([^<]*)<\/code>/.exec(
        shown.html,
      )?.[1];
    expect(link).toBeTruthy();
    rawToken = decode(link ?? "").slice(`${BASE}/invitations/`.length);
    expect(rawToken.length).toBeGreaterThan(20);

    // B opens the link and accepts; A confirms.
    const opened = await page(`/invitations/${rawToken}`, bruno.cookie);
    expect(opened.response.status).toBe(200);
    const accepted = await post(
      `/invitations/${rawToken}/accepter`,
      {},
      { cookie: bruno.cookie },
    );
    expect(accepted.headers.get("Location")).toBe(
      "/contacts?msg=invitation-acceptee",
    );
    const invitation = await env.DB.prepare(
      "SELECT id FROM contact_invitation WHERE inviter_id = ?1",
    )
      .bind(alice.id)
      .first<{ id: string }>();
    const confirmed = await post(
      `/contacts/demandes/${invitation?.id}/confirmer`,
      {},
      { cookie: alice.cookie },
    );
    expect(confirmed.status).toBe(303);

    // A's Claude sends a brief with the canary in the title and the five sections.
    const sent = await callTool(alice.token, "send_message", {
      to: bruno.email,
      ...sampleBrief(CANARY),
    });
    expect(sent.isError).toBe(false);
    messageId = String(sent.structured?.messageId);

    // Every queued e-mail goes out (arrival message, contact request, contact confirmed).
    await vi.waitFor(async () => {
      const open = await env.DB.prepare(
        "SELECT count(*) AS n FROM notification WHERE state IN ('pending', 'sending')",
      ).first<{ n: number }>();
      expect(open?.n).toBe(0);
      expect(
        testOutbox().filter(
          (mail) =>
            mail.to === bruno.email &&
            mail.subject === `Nouveau message sur ${env.PRODUCT_NAME}`,
        ),
      ).toHaveLength(1);
    });

    // B opens the message page, accepts, reads the page and downloads the file.
    const decision = await page(`/messages/${messageId}`, bruno.cookie);
    expect(decision.response.status).toBe(200);
    await post(`/messages/${messageId}/accepter`, {}, { cookie: bruno.cookie });
    readingHtml = (await page(`/messages/${messageId}`, bruno.cookie)).html;
    const download = await SELF.fetch(
      `${BASE}/messages/${messageId}/original.md`,
      { headers: { Cookie: bruno.cookie } },
    );
    expect(download.status).toBe(200);
    downloaded = await download.text();
  }, 120_000);

  afterAll(() => {
    capture.restore();
  });

  it("shows the canary on the recipient's reading page and in the download (positive control)", () => {
    expect(readingHtml).toContain(CANARY);
    expect(downloaded).toContain(CANARY);
    expect(downloaded.split(CANARY).length - 1).toBeGreaterThanOrEqual(6);
  });

  it("finds the canary in a clear table through the same scan (positive control)", async () => {
    await env.DB.prepare(
      "CREATE TABLE zz_scratch_control (note TEXT, bytes BLOB)",
    ).run();
    try {
      await env.DB.prepare(
        "INSERT INTO zz_scratch_control (note, bytes) VALUES (?1, CAST(?2 AS BLOB))",
      )
        .bind(`clear ${CANARY}`, `raw ${CANARY}`)
        .run();
      const hits = await scanDatabase({ canary: CANARY });
      expect(hits).toContain("zz_scratch_control (rows): canary");
      expect(hits).toContain("zz_scratch_control.bytes (bytes): canary");
    } finally {
      await env.DB.prepare("DROP TABLE zz_scratch_control").run();
    }
  });

  it("covers every table through sqlite_master, the phase-3 ones included", async () => {
    const names = await tables();
    for (const expected of [
      "message",
      "message_key",
      "contact",
      "contact_invitation",
      "notification",
      "credit_ledger",
      "user",
    ]) {
      expect(names).toContain(expected);
    }
    expect(names.some((name) => name.startsWith("sqlite_"))).toBe(false);
    expect(names.some((name) => name.startsWith("_cf_"))).toBe(false);
    // The message really is stored: the scan has something to miss.
    const stored = await env.DB.prepare(
      "SELECT length(ciphertext) AS n FROM message WHERE id = ?1",
    )
      .bind(messageId)
      .first<{ n: number }>();
    expect(stored?.n ?? 0).toBeGreaterThan(40);
  });

  it("finds neither the canary nor the raw invitation token in any table or BLOB", async () => {
    expect(await scanDatabase({ canary: CANARY, token: rawToken })).toEqual([]);
  });

  it("has no log line with the canary, the token, the display ticket, an identifier, an address or a name", () => {
    const logs = capture.text();
    expect(capture.lines.length).toBeGreaterThan(0);
    // Positive controls: the journey did produce these events.
    const events = capture.lines.map((line) => {
      try {
        return (JSON.parse(line) as { event?: string }).event;
      } catch {
        return undefined;
      }
    });
    for (const event of ["http_request", "mcp_request", "notification"]) {
      expect(events).toContain(event);
    }
    for (const secret of [
      CANARY,
      rawToken,
      ticket,
      "msg_",
      messageId,
      alice.email,
      bruno.email,
      NAME_A,
      NAME_B,
    ]) {
      expect(secret.length).toBeGreaterThan(3);
      expect(logs).not.toContain(secret);
    }
  });

  it("has no e-mail with the canary or a display name, while the recipient's arrival e-mail exists", () => {
    const arrival = testOutbox().filter(
      (mail) =>
        mail.to === bruno.email &&
        mail.subject === `Nouveau message sur ${env.PRODUCT_NAME}`,
    );
    expect(arrival).toHaveLength(1);
    const mails = outboxText([alice.email, bruno.email]);
    expect(mails).toContain(`Nouveau message sur ${env.PRODUCT_NAME}`);
    for (const secret of [CANARY, rawToken, NAME_A, NAME_B]) {
      expect(mails).not.toContain(secret);
    }
  });

  it("has no KV key or value with the canary, an address or a display name", async () => {
    // Positive control: the dump reads what is there.
    await env.OAUTH_KV.put("zz-scratch-control", `clear ${CANARY}`);
    try {
      expect(await dumpKv()).toContain(CANARY);
    } finally {
      await env.OAUTH_KV.delete("zz-scratch-control");
    }
    const kv = await dumpKv();
    expect(kv.length).toBeGreaterThan(0);
    for (const secret of [
      CANARY,
      rawToken,
      alice.email,
      bruno.email,
      NAME_A,
      NAME_B,
    ]) {
      expect(kv).not.toContain(secret);
    }
  });

  it("keeps the raw invitation token only in the link shown once", async () => {
    // The page that showed it once does not show it again.
    const again = await page(
      `/contacts/invitations/lien/${ticket}`,
      alice.cookie,
    );
    expect(again.html).not.toContain(rawToken);
    const row = await env.DB.prepare(
      "SELECT token_hash FROM contact_invitation WHERE inviter_id = ?1",
    )
      .bind(alice.id)
      .first<{ token_hash: string }>();
    expect(row?.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.token_hash).not.toBe(rawToken);
  });
});
