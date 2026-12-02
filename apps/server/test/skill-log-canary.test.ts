// Content hygiene over the whole journey of a skill (plan 09-10, SKILL-01, decision E8, invariant
// I5, threat T-09-50). A canary is placed in the name, in the description, in the body and in the
// name of a deposited file. Across share, web deposit, confirmation, arrival, preview, install,
// archive, read through the connector, a new version, its replacement, the sender's withdrawal, the
// withdrawal e-mail, the mark « retirée » and the hourly run a month on, the canary appears:
//   - on the pages where it must (the confirmation, the preview, the installed page, the archive
//     and the answer of open_message), which is the positive control that the scans can fail;
//   - nowhere else: not in a log line, not in an e-mail (arrival and withdrawal: subject, text and
//     HTML), not in KV, not in any column of any table (text and BLOB alike), and not in the
//     refusal page that rejects a file whose NAME carries it.
// Escape every invisible character of a test text as \uXXXX: the edit tool may write the raw character.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runEgressMaintenance } from "../src/core/policy/egress.ts";
import { testOutbox } from "../src/email/sender.ts";
import { LogEventSchema, ROUTE_TEMPLATES } from "../src/log.ts";
import { BASE, captureConsole } from "./helpers/oauth-flow.ts";
import { callTool } from "./helpers/phase3.ts";
import { scanAllTables } from "./helpers/phase6.ts";
import { postMultipart, skillPair } from "./helpers/phase9.ts";
import { page, post } from "./helpers/signin.ts";
import { readStoredZip } from "./helpers/zip-reader.ts";

const DAY = 24 * 3600 * 1000;

function randomHex(bytes: number): string {
  return [...crypto.getRandomValues(new Uint8Array(bytes))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

// The four canaries of one run. The name stays inside the rule of a skill name ([a-z0-9-]).
const RUN = randomHex(6);
const CANARY_NAME = `canary-${RUN}`;
const CANARY_DESC = `CANARYDESC${RUN}`;
const CANARY_BODY = `CANARYBODY${RUN}`;
const CANARY_FILE = `CANARYFILE${RUN}.md`;
const NEEDLES = [CANARY_NAME, CANARY_DESC, CANARY_BODY, CANARY_FILE, RUN];

function skillText(version: number): string {
  return [
    "---",
    `name: ${CANARY_NAME}`,
    `description: ${CANARY_DESC} relance les clients en retard, version ${version}.`,
    "---",
    "",
    `# ${CANARY_BODY}`,
    "",
    `Version ${version} : quand l'utilisateur le demande, rédige un court message poli.`,
    "",
  ].join("\n");
}

let capture: ReturnType<typeof captureConsole> | null = null;
afterEach(() => {
  capture?.restore();
  capture = null;
  vi.useRealTimers();
});

describe("the content of a skill over its whole journey", {
  timeout: 180_000,
}, () => {
  it("reaches only the pages and the archive that must show it, never a log, an e-mail, KV or a plaintext column", async () => {
    capture = captureConsole();
    const outboxStart = testOutbox().length;
    const { a: lea, b: paul } = await skillPair("p9-10-canary");
    const forbiddenShapes: string[] = [];
    const remember = (...values: Array<string | null | undefined>): void => {
      for (const value of values) {
        if (value) {
          forbiddenShapes.push(value);
        }
      }
    };
    remember(lea.email, paul.email);

    // The contact id the deposit page offers: read from the page, as a browser does.
    const form = await page("/skills/envoyer", lea.cookie);
    const contact = /name="contact" value="(ct_[A-Za-z0-9_-]{22})"/.exec(
      form.html,
    )?.[1];
    expect(contact, "the deposit page lists the contact").toBeDefined();

    // A file whose NAME carries the canary is refused by name and the name is never echoed.
    const wrongName = await postMultipart(
      "/skills/envoyer",
      {
        fields: { contact: String(contact) },
        file: { field: "skill_file", name: CANARY_FILE, bytes: skillText(1) },
      },
      { cookie: lea.cookie },
    );
    expect(wrongName.status).toBe(422);
    const wrongNameHtml = await wrongName.text();
    for (const needle of [CANARY_FILE, RUN]) {
      expect(wrongNameHtml, "refusal page echoes the file name").not.toContain(
        needle,
      );
    }

    // v1: deposited on the web as SKILL.md, confirmed on the web.
    const deposited = await postMultipart(
      "/skills/envoyer",
      {
        fields: { contact: String(contact) },
        file: { field: "skill_file", name: "SKILL.md", bytes: skillText(1) },
      },
      { cookie: lea.cookie },
    );
    expect(deposited.status).toBe(303);
    const confirmUrl = deposited.headers.get("Location") ?? "";
    const pendingId = confirmUrl.split("/").pop();
    remember(pendingId);
    const confirmPage = await page(confirmUrl, lea.cookie);
    // Positive control: the confirmation shows the exact text, canaries included.
    expect(confirmPage.html).toContain(CANARY_BODY);
    expect(confirmPage.html).toContain(CANARY_NAME);
    expect(
      (
        await post(
          `/confirmer/${pendingId}/envoyer`,
          {},
          { cookie: lea.cookie },
        )
      ).status,
    ).toBe(303);
    const sentRow = await env.DB.prepare(
      "SELECT message_id FROM pending_send WHERE id = ?1",
    )
      .bind(pendingId)
      .first<{ message_id: string }>();
    const v1 = String(sentRow?.message_id);
    remember(v1);

    // Paul: inbox, preview (the canary is there), install, installed page, archive, reading.
    await page("/messages", paul.cookie);
    const preview = await page(`/messages/${v1}`, paul.cookie);
    expect(preview.response.status).toBe(200);
    expect(preview.html, "positive control: the preview").toContain(
      CANARY_BODY,
    );
    expect(
      (await post(`/messages/${v1}/installer`, {}, { cookie: paul.cookie }))
        .status,
    ).toBe(303);
    const install1 = String(
      (
        await env.DB.prepare(
          "SELECT id FROM skill_install WHERE message_id = ?1",
        )
          .bind(v1)
          .first<{ id: string }>()
      )?.id,
    );
    remember(install1);
    const installed = await page(`/skills/${install1}`, paul.cookie);
    expect(installed.html).toContain(CANARY_NAME);
    await page("/skills", paul.cookie);
    const archive = await fetchWithCookie(
      `/skills/${install1}/telecharger`,
      paul.cookie,
    );
    expect(archive.status).toBe(200);
    expect(archive.headers.get("content-type")).toBe("application/zip");
    const bytes = new Uint8Array(await archive.arrayBuffer());
    const entries = readStoredZip(bytes).entries;
    const file = entries.find((entry) => entry.name.endsWith("/SKILL.md"));
    const archived = new TextDecoder().decode(file?.data);
    // Positive control: the decrypted archive carries the canary.
    expect(archived).toContain(CANARY_BODY);
    expect(archived).toContain(CANARY_NAME);
    const read = await callTool(paul.token, "open_message", { id: v1 });
    expect(read.isError).toBe(false);
    // Positive control: the answer carries it, inside the markers.
    expect(read.text).toContain(CANARY_BODY);
    await callTool(paul.token, "list_inbox", {});
    await callTool(lea.token, "list_sent", {});
    await page("/envois", lea.cookie);
    await page(`/envois/${v1}`, lea.cookie);

    // v2: shared by the tool, confirmed, previewed against the installed copy, installed (replaces v1).
    await env.DB.prepare("DELETE FROM rate_bucket").run();
    const share2 = await callTool(lea.token, "share_skill", {
      to: paul.email,
      skill_md: skillText(2),
    });
    expect(share2.structured?.status).toBe("pending");
    const pending2 = String(share2.structured?.confirmationUrl)
      .split("/")
      .pop();
    remember(pending2);
    await page(`/confirmer/${pending2}`, lea.cookie);
    expect(
      (await post(`/confirmer/${pending2}/envoyer`, {}, { cookie: lea.cookie }))
        .status,
    ).toBe(303);
    const v2 = String(
      (
        await env.DB.prepare(
          "SELECT message_id FROM pending_send WHERE id = ?1",
        )
          .bind(pending2)
          .first<{ message_id: string }>()
      )?.message_id,
    );
    remember(v2);
    const preview2 = await page(`/messages/${v2}`, paul.cookie);
    expect(preview2.html, "positive control: the version diff").toContain(
      "Nouvelle version",
    );
    expect(preview2.html).toContain(CANARY_BODY);
    expect(
      (await post(`/messages/${v2}/installer`, {}, { cookie: paul.cookie }))
        .status,
    ).toBe(303);
    const install2 = String(
      (
        await env.DB.prepare(
          "SELECT id FROM skill_install WHERE message_id = ?1",
        )
          .bind(v2)
          .first<{ id: string }>()
      )?.id,
    );
    remember(install2);
    await page(`/skills/${install1}`, paul.cookie);
    await page(`/skills/${install2}`, paul.cookie);

    // The sender withdraws v2: the confirmation page, the POST, the e-mail, the recipient's page.
    await page(`/envois/${v2}/retirer`, lea.cookie);
    expect(
      (await post(`/envois/${v2}/retirer`, {}, { cookie: lea.cookie })).status,
    ).toBe(303);
    await vi.waitFor(
      () => {
        expect(
          testOutbox()
            .slice(outboxStart)
            .filter((mail) => mail.subject.includes("a été retirée")),
        ).toHaveLength(1);
      },
      { timeout: 5000 },
    );
    const withdrawn = await page(`/skills/${install2}`, paul.cookie);
    expect(withdrawn.html).toContain(CANARY_NAME);
    await page(`/envois/${v2}`, lea.cookie);
    await page("/messages", paul.cookie);

    // The recipient marks it removed; the sender's and the recipient's pages again.
    expect(
      (
        await post(
          `/skills/${install2}/retiree`,
          { retiree: "oui" },
          { cookie: paul.cookie },
        )
      ).status,
    ).toBe(303);
    await page(`/skills/${install2}`, paul.cookie);
    await page("/skills", paul.cookie);
    await page(`/envois/${v1}`, lea.cookie);

    // The hourly run, a month on.
    await runEgressMaintenance(env.DB, Date.now() + 31 * DAY);

    // 1. Logs.
    const lines = capture.lines;
    const text = capture.text();
    expect(lines.length).toBeGreaterThan(40);
    for (const needle of NEEDLES) {
      expect(text, `a log line carries ${needle.slice(0, 12)}`).not.toContain(
        needle,
      );
    }
    for (const value of forbiddenShapes) {
      expect(text, "a log line carries an id or an address").not.toContain(
        value,
      );
    }
    expect(text).not.toMatch(/msg_[A-Za-z0-9_-]{22}/);
    expect(text).not.toMatch(/sk_[A-Za-z0-9_-]{22}/);
    expect(text).not.toMatch(/[0-9a-f]{32}/);
    expect(text).not.toMatch(/[^\s"]@[^\s"]/);
    const events = new Set<string>();
    for (const line of lines) {
      const parsed = LogEventSchema.safeParse(JSON.parse(line));
      expect(
        parsed.success,
        `line outside the schema: ${line.slice(0, 80)}`,
      ).toBe(true);
      if (parsed.success) {
        events.add(parsed.data.event);
        if (parsed.data.route !== undefined) {
          expect(ROUTE_TEMPLATES).toContain(parsed.data.route);
        }
      }
    }
    // The journey did produce the lines that matter: the proof is not an empty capture.
    for (const event of [
      "skill_share",
      "skill_install",
      "skill_zip",
      "skill_withdraw",
      "skill_removed",
      "http_request",
    ]) {
      expect(events, `no ${event} line over the journey`).toContain(event);
    }

    // 2. E-mails: arrival and withdrawal, subject, text and HTML.
    const mails = testOutbox().slice(outboxStart);
    const arrivals = mails.filter((mail) =>
      mail.subject.startsWith("Nouveau message sur "),
    );
    const withdrawals = mails.filter((mail) =>
      mail.subject.includes("a été retirée"),
    );
    expect(arrivals.length, "arrival e-mails").toBeGreaterThanOrEqual(1);
    expect(withdrawals, "withdrawal e-mail").toHaveLength(1);
    for (const mail of mails) {
      for (const part of [mail.subject, mail.text, mail.html]) {
        for (const needle of NEEDLES) {
          expect(
            part,
            `an e-mail carries ${needle.slice(0, 12)}`,
          ).not.toContain(needle);
        }
      }
    }

    // 3. KV: the positive control first, then the real dump.
    await env.OAUTH_KV.put("zz-scratch-control", `clear ${CANARY_BODY}`);
    try {
      expect(await dumpKv()).toContain(CANARY_BODY);
    } finally {
      await env.OAUTH_KV.delete("zz-scratch-control");
    }
    const kv = await dumpKv();
    expect(kv.length).toBeGreaterThan(0);
    for (const needle of NEEDLES) {
      expect(kv, `KV carries ${needle.slice(0, 12)}`).not.toContain(needle);
    }

    // 4. Every column of every table, text and BLOB: the scan sees a known plaintext (the verified
    // e-mail of the sender is stored in the clear) and finds no canary.
    const control = await scanAllTables([lea.email]);
    expect(control.length, "the scan reads plaintext columns").toBeGreaterThan(
      0,
    );
    expect(await scanAllTables(NEEDLES)).toEqual([]);
  });
});

describe("the scans of the journey can fail", () => {
  it("sees a canary written to the outbox, and the console guard turns a free-text line into an event without content", async () => {
    capture = captureConsole();
    console.log(JSON.stringify({ event: "control", note: CANARY_BODY }));
    expect(capture.text()).not.toContain(CANARY_BODY);
    expect(capture.text()).toContain("console_suppressed");
    capture.restore();
    capture = null;
    const before = testOutbox().length;
    testOutbox().push({
      to: "control@relay.invalid",
      subject: "control",
      text: CANARY_BODY,
      html: "",
    });
    const mails = testOutbox().slice(before);
    expect(mails.some((mail) => mail.text.includes(CANARY_BODY))).toBe(true);
    testOutbox().length = before;
  });
});

// The archive route with the session cookie.
function fetchWithCookie(path: string, cookie: string): Promise<Response> {
  return SELF.fetch(`${BASE}${path}`, {
    redirect: "manual",
    headers: { Cookie: cookie },
  });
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
