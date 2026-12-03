// The link page is safe to be opened by anything (plan 06-03, UI-SPEC D70, research Pitfalls 2-3):
// a mail link scanner or a chat preview fetcher that opens /i/:token any number of times changes
// nothing, learns nothing from the head of the page, and gets the same status and headers on HEAD
// as on GET. Expected copy is built from env.PRODUCT_NAME, never hardcoded.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { findByToken } from "../src/core/invite/visitor.ts";
import { CSP_PAGE } from "../src/ui/page.tsx";
import { BASE } from "./helpers/oauth-flow.ts";
import { accountWithClaude, type ClaudeAccount } from "./helpers/phase3.ts";
import { tableSnapshot } from "./helpers/phase4.ts";
import {
  acceptInvitation,
  allTables,
  invitationRow,
  inviteByTool,
  proveMailbox,
} from "./helpers/phase6.ts";
import { freshEmail, post } from "./helpers/signin.ts";

const TITLE = `Un message vous attend — ${env.PRODUCT_NAME}`;

const SCANNER_AGENTS = [
  "Mozilla/5.0 (compatible; Microsoft Office Protocol Discovery) SafeLinks/1.0",
  "WhatsApp/2.23.20.0 A",
  "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
  "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
  "Twitterbot/1.0",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
];

function open(
  path: string,
  method: "GET" | "HEAD",
  extra: Record<string, string> = {},
): Promise<Response> {
  return SELF.fetch(`${BASE}${path}`, {
    method,
    redirect: "manual",
    headers: extra,
  });
}

// The header set of a response as sorted lines, to compare GET and HEAD.
function headerLines(response: Response): string[] {
  return [...response.headers.entries()]
    .map(([name, value]) => `${name}: ${value}`)
    .sort();
}

// A page carries no-transform next to no-store (the edge must not rewrite HTML); a redirect has no
// HTML body and keeps the bare no-store.
function expectLinkPageHeaders(
  response: Response,
  cache = "no-store, no-transform",
): void {
  expect(response.headers.get("Cache-Control")).toBe(cache);
  expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
  expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
  expect(response.headers.get("X-Frame-Options")).toBe("DENY");
  expect(response.headers.get("Content-Security-Policy")).toBe(CSP_PAGE);
}

function expectGenericHead(html: string): void {
  expect(html).toContain(`<title>${TITLE}</title>`);
  expect(html).not.toContain('<meta name="description"');
  expect(html).not.toContain('property="og:');
  expect(html).not.toContain('name="og:');
  expect(html).not.toContain('name="twitter:');
}

describe("the link page is read-only and generic", { timeout: 30_000 }, () => {
  let alice: ClaudeAccount;
  let token: string;
  let invitationId: string;

  it("is opened twenty times by scanners and previewers without changing any table", async () => {
    alice = await accountWithClaude("scan-a", "Alice Scanner");
    const invited = await inviteByTool(
      alice,
      freshEmail("scan-invitee"),
      "CANARY-06-SCAN",
    );
    token = invited.token;
    invitationId = invited.invitationId;

    const tables = await allTables();
    const before = await tableSnapshot(tables);
    for (let round = 0; round < 10; round += 1) {
      for (const agent of SCANNER_AGENTS) {
        const headers = { "User-Agent": agent };
        const got = await open(`/i/${token}`, "GET", headers);
        expect(got.status).toBe(200);
        await got.text();
        const head = await open(`/i/${token}`, "HEAD", headers);
        expect(head.status).toBe(200);
      }
    }
    expect((await tableSnapshot(tables)) === before).toBe(true);
    expect((await invitationRow(invitationId))?.otp_sends).toBe(0);
    expect((await invitationRow(invitationId))?.state).toBe("pending");
  });

  it("answers HEAD with the status and headers of GET and no body", async () => {
    const got = await open(`/i/${token}`, "GET");
    const head = await open(`/i/${token}`, "HEAD");
    expect(head.status).toBe(got.status);
    expect(headerLines(head)).toEqual(headerLines(got));
    expect(await head.text()).toBe("");
    expect((await got.text()).length).toBeGreaterThan(0);

    const unknown = `/i/${"a".repeat(40)}`;
    const gotUnknown = await open(unknown, "GET");
    const headUnknown = await open(unknown, "HEAD");
    expect(headUnknown.status).toBe(404);
    expect(headUnknown.status).toBe(gotUnknown.status);
    expect(headerLines(headUnknown)).toEqual(headerLines(gotUnknown));
    expect(await headUnknown.text()).toBe("");
  });

  it("gives every rendering the same generic title, no description, no card tags and the link-page headers", async () => {
    const pages: { name: string; response: Response }[] = [];
    pages.push({ name: "landing", response: await open(`/i/${token}`, "GET") });
    pages.push({
      name: "unknown token",
      response: await open(`/i/${"b".repeat(40)}`, "GET"),
    });
    pages.push({
      name: "malformed token",
      response: await open("/i/not-a-token", "GET"),
    });
    for (const { name, response } of pages) {
      expectLinkPageHeaders(response);
      expectGenericHead(await response.text());
      expect(name.length).toBeGreaterThan(0);
    }
    // The two neutral pages are one page: same status, same body.
    const neutral = await Promise.all(
      [`/i/${"c".repeat(40)}`, "/i/zz"].map(async (path) => {
        const response = await open(path, "GET");
        return { status: response.status, body: await response.text() };
      }),
    );
    expect(neutral[0]?.status).toBe(404);
    expect(neutral[1]?.status).toBe(404);
    expect(neutral[0]?.body === neutral[1]?.body).toBe(true);
  });

  it("keeps the generic head and the headers on the decision page and on the claimer's redirect", async () => {
    const address = freshEmail("scan-proof");
    const second = await inviteByTool(alice, address, "CANARY-06-SCAN2");
    const cookie = await proveMailbox(second.token, address, "Carole Scanner");

    const decision = await open(`/i/${second.token}`, "GET", {
      Cookie: cookie,
    });
    expect(decision.status).toBe(200);
    expectLinkPageHeaders(decision);
    const html = await decision.text();
    expectGenericHead(html);
    expect(html).toContain(`/i/${second.token}/accepter`);
    expect(html).not.toContain("CANARY-06-SCAN2");

    // The decision page is a read: opening it twice writes nothing.
    const tables = await allTables();
    const before = await tableSnapshot(tables);
    await (await open(`/i/${second.token}`, "GET", { Cookie: cookie })).text();
    await open(`/i/${second.token}`, "HEAD", { Cookie: cookie });
    expect((await tableSnapshot(tables)) === before).toBe(true);

    const accepted = await acceptInvitation(cookie, second.token);
    expect(accepted.status).toBe(303);
    expectLinkPageHeaders(accepted, "no-store");
    const claimer = await open(`/i/${second.token}`, "GET", { Cookie: cookie });
    expect(claimer.status).toBe(303);
    expect(claimer.headers.get("Location")).toBe(
      `/premiers-pas/${second.invitationId}`,
    );
    expectLinkPageHeaders(claimer, "no-store");
  });

  it("carries the same headers on the code request answer", async () => {
    const response = await post(`/i/${token}/code`, {
      email: freshEmail("scan-typed"),
    });
    expect(response.status).toBe(200);
    expectLinkPageHeaders(response);
    expect(response.headers.get("Content-Type")).toContain("text/html");
  });

  it("refuses a malformed token before any query", async () => {
    let prepared = 0;
    const counting = new Proxy(env.DB, {
      get(target, prop) {
        if (prop === "prepare") {
          return (sql: string) => {
            prepared += 1;
            return target.prepare(sql);
          };
        }
        const value = Reflect.get(target, prop);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    for (const bad of [
      "",
      "abc",
      "A".repeat(40),
      "g".repeat(40),
      "a".repeat(39),
      "a".repeat(41),
      `${"a".repeat(39)}%`,
    ]) {
      expect(await findByToken(counting, bad, Date.now())).toBeNull();
    }
    expect(prepared).toBe(0);
    // The control: a well-formed token does reach the database.
    expect(await findByToken(counting, "a".repeat(40), Date.now())).toBeNull();
    expect(prepared).toBe(1);
  });
});
