// Phase 6 guards (plan 06-12, UI-SPEC « Post-build review gate » 4, 5, 6, 14 and the privacy rows of
// « UI Considerations »): reading an invitation page never writes, the pairs that must look the
// same do look the same, the words of the sender-facing surfaces are the honest ones and none of the
// forbidden ones, the buttons are in the safe order and the right colours, every action has one
// winner when it is submitted twice, the stylesheet and the icon set are the ones the phase
// declared, and no table holds an address, a link token or a backup code in clear. Large HTML
// strings are compared as booleans, never as a diff.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { INVITE_LIMITS } from "../src/core/invite/config.ts";
import { sha256Hex } from "../src/core/invite/crypto.ts";
import { runEgressMaintenance } from "../src/core/policy/egress.ts";
import {
  invitationServiceLimitText,
  invitationsClosedText,
} from "../src/read/invite-text.ts";
import { Icon, type IconName } from "../src/ui/components.tsx";
import { CURRENT_CSS_CLASSES, classSetOf } from "./helpers/css-classes.ts";
import { BASE } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  sampleBrief,
} from "./helpers/phase3.ts";
import { tableSnapshot } from "./helpers/phase4.ts";
import { browse } from "./helpers/phase5-journey.ts";
import {
  acceptInvitation,
  addressShape,
  ageAccount,
  allTables,
  claimByTool,
  hintOf,
  invitationRow,
  inviteByTool,
  proveMailbox,
  scanAllTables,
  seedInvitation,
  taintAccount,
} from "./helpers/phase6.ts";
import {
  BRIEF_CANARY,
  buildPhase6World,
  type Phase6World,
} from "./helpers/phase6-journey.ts";
import { decode, freshEmail, h1Of, post } from "./helpers/signin.ts";

const DAY = 24 * 3600 * 1000;
const FORBIDDEN_WORDS = /signal|suspen|opposition|bloqu/i;
const SCANNERS = [
  "Mozilla/5.0 (compatible; Slackbot-LinkExpanding 1.0)",
  "WhatsApp/2.23.20 A",
  "Mozilla/5.0 (Windows NT 10.0) Microsoft Office SafeLinks Protection",
  "curl/8.5.0",
];

let w: Phase6World;
let tables: string[];
// A second sender for the rounds of this file: the world's sender keeps its own cap for the world.
let s2: ClaudeAccount;
// Every address, token and code a test of this file creates, for the closing privacy scan.
const addressesNeverProven: string[] = [];
const tokens: string[] = [];
const codes: string[] = [];

beforeAll(async () => {
  w = await buildPhase6World("p6g");
  tables = await allTables();
  s2 = await accountWithClaude("p6g-s2", "Samia Expéditrice");
  await ageAccount(s2.id);
  addressesNeverProven.push(
    w.pending.address,
    w.declined.address,
    w.reported.address,
    w.senderDeclined.address,
    w.revoked.address,
    w.expiredStored.address,
    w.expiredRead.address,
  );
  tokens.push(
    w.pending.token,
    w.proven.token,
    w.claimed.token,
    w.confirmed.token,
    w.declined.token,
    w.reported.token,
    w.revoked.token,
  );
  codes.push(w.pending.code, w.proven.code, w.claimed.code);
}, 180_000);

function visible(html: string): string {
  return decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
}

function mainOf(html: string): string {
  return /<main[\s\S]*?<\/main>/.exec(html)?.[0] ?? "";
}

function location(response: Response): string {
  return response.headers.get("Location") ?? "";
}

// Dates, ids, the link, the code, the hint of every address in `addresses` and the typed address
// replaced by markers: what two equal answers may legitimately differ by.
function unify(html: string, addresses: string[] = []): string {
  let out = html
    .replace(/<time datetime="[^"]*">[^<]*<\/time>/g, "<time/>")
    .replace(/<title>[\s\S]*?<\/title>/, "")
    .replace(/\/i\/[0-9a-f]{40}/g, "/i/{TOKEN}")
    .replace(
      /[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}/g,
      "{CODE}",
    )
    .replace(/msg_[A-Za-z0-9_-]{22}/g, "{MSG}")
    .replace(/[0-9a-f]{32}/g, "{ID}");
  for (const address of addresses) {
    out = out
      .replaceAll(address, "{ADDRESS}")
      .replaceAll(hintOf(address), "{HINT}");
  }
  return out;
}

// Two renders that must be byte-identical; the label names where they first differ.
function expectSame(label: string, a: string, b: string): void {
  let at = 0;
  while (at < a.length && a[at] === b[at]) {
    at += 1;
  }
  expect(
    a === b,
    `${label}: first difference at ${at}: «${a.slice(Math.max(0, at - 30), at + 50)}» against «${b.slice(Math.max(0, at - 30), at + 50)}»`,
  ).toBe(true);
}

describe("reading an invitation page writes nothing (gate 4)", () => {
  it("leaves every table identical after ten GETs and HEADs of the seven routes with scanner User-Agents", async () => {
    expect(tables.length).toBeGreaterThan(10);
    const routes: { path: string; cookie?: string }[] = [
      { path: `/i/${w.pending.token}` },
      { path: `/i/${w.pending.token}`, cookie: w.stranger.cookie },
      { path: `/i/${w.proven.token}`, cookie: w.proven.cookie },
      { path: `/i/${w.pending.token}/refuser` },
      { path: `/i/${w.pending.token}/signaler` },
      { path: `/i/${w.proven.token}/refuser`, cookie: w.proven.cookie },
      { path: "/invitation" },
      { path: `/partager/${w.pending.invitationId}`, cookie: w.sender.cookie },
      { path: `/partager/${w.expiredRead.id}`, cookie: w.sender.cookie },
      {
        path: `/partager/${w.pending.invitationId}/retirer`,
        cookie: w.sender.cookie,
      },
      {
        path: `/premiers-pas/${w.claimed.invitationId}`,
        cookie: w.claimed.cookie,
      },
      {
        path: `/premiers-pas/${w.confirmed.invitationId}`,
        cookie: w.confirmed.cookie,
      },
      {
        path: `/contacts/demandes/${w.claimed.requestId}`,
        cookie: w.sender.cookie,
      },
      { path: `/i/${"f".repeat(40)}` },
    ];
    const before = await tableSnapshot(tables);
    for (let visit = 0; visit < 10; visit += 1) {
      const agent = SCANNERS[visit % SCANNERS.length] ?? "curl/8.5.0";
      for (const { path, cookie } of routes) {
        for (const method of ["GET", "HEAD"]) {
          const response = await SELF.fetch(`${BASE}${path}`, {
            method,
            redirect: "manual",
            headers: {
              "User-Agent": agent,
              Accept: "text/html",
              ...(cookie ? { Cookie: cookie } : {}),
            },
          });
          await response.text();
          expect(response.status, `${method} ${path}`).toBeLessThan(500);
        }
      }
    }
    expect((await tableSnapshot(tables)) === before).toBe(true);
  }, 120_000);
});

describe("pairs that must look the same do (gate 5)", () => {
  it("answers the proof request identically for the invited, another and a malformed address", async () => {
    const target = await seedInvitation({
      senderId: w.sender.id,
      createdAt: Date.now() - 3 * DAY,
    });
    tokens.push(target.token);
    const other = freshEmail("p6g-other");
    // A person who asks for a code at the invited address has an account and a pending sign-in
    // code under it, by design; the address typed by someone else rests nowhere.
    addressesNeverProven.push(other);
    const typed = [target.address, other, "pas-une-adresse"];
    const answers: { status: number; body: string }[] = [];
    for (const address of typed) {
      const response = await post(`/i/${target.token}/code`, {
        email: address,
      });
      const html = await response.text();
      answers.push({
        status: response.status,
        body: unify(html.replaceAll(address, "{TYPED}")),
      });
    }
    expect(answers.map((a) => a.status)).toEqual([200, 200, 200]);
    expect(answers[1]?.body === answers[0]?.body).toBe(true);
    expect(answers[2]?.body === answers[0]?.body).toBe(true);
  });

  it("answers the backup-code page identically for an unknown code and for an expired invitation's code", async () => {
    const address = freshEmail("p6g-expired-code");
    addressesNeverProven.push(address);
    const invited = await inviteByTool(s2, address);
    tokens.push(invited.token);
    codes.push(invited.code);
    await env.DB.prepare(
      "UPDATE brief_invitation SET expires_at = ?2 WHERE id = ?1",
    )
      .bind(invited.invitationId, Date.now() - 1000)
      .run();
    const expired = await post("/invitation", { code: invited.code });
    const unknown = await post("/invitation", { code: "ZZZZ-ZZZZ-ZZZZ" });
    const expiredBody = await expired.text();
    const unknownBody = await unknown.text();
    expect(expired.status).toBe(400);
    expect(unknown.status).toBe(400);
    expect(
      unify(expiredBody).replace(/value="[^"]*"/g, "") ===
        unify(unknownBody).replace(/value="[^"]*"/g, ""),
    ).toBe(true);
  });

  it("answers one neutral page for every cause of a dead link", async () => {
    const causes: { label: string; path: string; cookie?: string }[] = [
      { label: "unknown", path: `/i/${"f".repeat(40)}` },
      { label: "malformed", path: "/i/pas-un-jeton" },
      { label: "declined", path: `/i/${w.declined.token}` },
      { label: "reported", path: `/i/${w.reported.token}` },
      { label: "sender_declined", path: `/i/${w.senderDeclined.token}` },
      { label: "revoked", path: `/i/${w.revoked.token}` },
      { label: "expired", path: `/i/${w.expiredStored.token}` },
      { label: "expired by the clock", path: `/i/${w.expiredRead.token}` },
      {
        label: "claimed by another",
        path: `/i/${w.claimed.token}`,
        cookie: w.stranger.cookie,
      },
    ];
    const bodies: string[] = [];
    for (const cause of causes) {
      const { response, html } = await browse(cause.path, cause.cookie);
      expect(response.status, cause.label).toBe(404);
      bodies.push(
        unify(html, []).replace(/<a class="[^"]*" href="#contenu">/, ""),
      );
    }
    // Only the viewer's own session address may differ in the shell; compare without a cookie.
    const anonymous = causes.filter((cause) => cause.cookie === undefined);
    const first = bodies[0];
    for (const [index] of anonymous.entries()) {
      expect(bodies[index] === first, anonymous[index]?.label).toBe(true);
    }
    const another = bodies[bodies.length - 1] ?? "";
    expect(another.includes(w.stranger.email)).toBe(false);
  });

  it("answers one 404 on the share page and on the guide for a foreign, an unknown and a malformed id", async () => {
    for (const build of [
      (id: string) => `/partager/${id}`,
      (id: string) => `/premiers-pas/${id}`,
    ]) {
      const answers = [
        build(w.pending.invitationId),
        build(w.claimed.invitationId),
        build("0".repeat(32)),
        build("pas-un-id"),
      ];
      const bodies: string[] = [];
      for (const path of answers) {
        const { response, html } = await browse(path, w.stranger.cookie);
        expect(response.status, path).toBe(404);
        bodies.push(unify(html).replace(/pas-un-id/g, "{ID}"));
      }
      for (const body of bodies) {
        expect(body === bodies[0]).toBe(true);
      }
    }
  });

  it("gives an existing account that is no contact and an unknown address the same tool result", async () => {
    const unknown = freshEmail("p6g-unknown");
    const existing = w.stranger.email;
    addressesNeverProven.push(unknown);
    const first = await callTool(s2.token, "send_message", {
      to: existing,
      ...sampleBrief(),
    });
    const second = await callTool(s2.token, "send_message", {
      to: unknown,
      ...sampleBrief(),
    });
    expect(first.isError).toBe(second.isError);
    expectSame(
      "tool result",
      addressShape(first.text, existing),
      addressShape(second.text, unknown),
    );
    for (const call of [first, second]) {
      const link = /\/i\/([0-9a-f]{40})/.exec(call.text)?.[1];
      if (link) {
        tokens.push(link);
      }
    }
  });

  it("renders a report exactly like a refusal on the share page, the /contacts row, the /envois row and the list_sent line", async () => {
    const t = Date.now() - 2 * DAY;
    const pair = [] as { id: string; address: string; messageId: string }[];
    for (const state of ["declined", "reported"]) {
      const seeded = await seedInvitation({
        senderId: s2.id,
        state,
        createdAt: t,
        expiresAt: t + 14 * DAY,
        address: freshEmail("rep"),
      });
      await env.DB.prepare(
        "UPDATE brief_invitation SET resolved_at = ?2 WHERE id = ?1",
      )
        .bind(seeded.id, t + DAY)
        .run();
      addressesNeverProven.push(seeded.address);
      const row = await invitationRow(seeded.id);
      pair.push({
        id: seeded.id,
        address: seeded.address,
        messageId: row?.message_id ?? "",
      });
    }
    const [declined, reported] = pair;
    if (!declined || !reported) {
      throw new Error("no pair");
    }
    const share = [
      await browse(`/partager/${declined.id}`, s2.cookie),
      await browse(`/partager/${reported.id}`, s2.cookie),
    ];
    expectSame(
      "share page",
      unify(mainOf(share[0]?.html ?? ""), [declined.address]),
      unify(mainOf(share[1]?.html ?? ""), [reported.address]),
    );
    const rowOf = (html: string, href: string): string =>
      html
        .split('<li class="row card">')
        .slice(1)
        .find((item) => item.includes(`href="${href}"`))
        ?.split("</li>")[0] ?? "";
    const contacts = await browse("/contacts", s2.cookie);
    const a = rowOf(contacts.html, `/partager/${declined.id}`);
    const b = rowOf(contacts.html, `/partager/${reported.id}`);
    expect(a).not.toBe("");
    expectSame(
      "/contacts row",
      unify(a, [declined.address]),
      unify(b, [reported.address]),
    );
    const envois = await browse("/envois", s2.cookie);
    const c = rowOf(envois.html, `/envois/${declined.messageId}`);
    const d = rowOf(envois.html, `/envois/${reported.messageId}`);
    expect(c).not.toBe("");
    expectSame(
      "/envois row",
      unify(c, [declined.address]).replaceAll(declined.messageId, "{MSG}"),
      unify(d, [reported.address]).replaceAll(reported.messageId, "{MSG}"),
    );
    const listed = (await callTool(s2.token, "list_sent", {})).text.split("\n");
    // The number in front of a line is its rank in the list, not part of what the line says.
    const lineOf = (messageId: string): string =>
      (listed.find((line) => line.includes(messageId)) ?? "").replace(
        /^\d+\. /,
        "",
      );
    const e = lineOf(declined.messageId);
    expect(e).not.toBe("");
    expectSame(
      "list_sent line",
      e.replaceAll(declined.messageId, "{MSG}"),
      lineOf(reported.messageId).replaceAll(reported.messageId, "{MSG}"),
    );
  });
});

describe("words of the sender-facing surfaces (gate 6)", () => {
  it("says « Vous avez retiré » only for a retired invitation and « Vous n'avez pas confirmé » only for one not confirmed", async () => {
    const states: [string, string][] = [
      ["pending", w.pending.invitationId],
      ["claimed", w.claimed.invitationId],
      ["confirmed", w.confirmed.invitationId],
      ["declined", w.declined.id],
      ["reported", w.reported.id],
      ["sender_declined", w.senderDeclined.id],
      ["revoked", w.revoked.id],
      ["expired", w.expiredStored.id],
      ["expired by the clock", w.expiredRead.id],
    ];
    for (const [state, id] of states) {
      const main = visible(
        mainOf((await browse(`/partager/${id}`, w.sender.cookie)).html),
      );
      expect(main.includes("Vous avez retiré"), state).toBe(
        state === "revoked",
      );
      expect(main.includes("Vous n'avez pas confirmé"), state).toBe(
        state === "sender_declined",
      );
      expect(
        FORBIDDEN_WORDS.test(main),
        `${state}: ${main.match(FORBIDDEN_WORDS)?.[0]}`,
      ).toBe(false);
    }
  });

  it("uses none of the forbidden words on the retire page, the confirmation page, the /contacts section and every tool text", async () => {
    const retire = visible(
      mainOf(
        (
          await browse(
            `/partager/${w.pending.invitationId}/retirer`,
            w.sender.cookie,
          )
        ).html,
      ),
    );
    expect(FORBIDDEN_WORDS.test(retire)).toBe(false);
    const confirmation = visible(
      mainOf(
        (
          await browse(
            `/contacts/demandes/${w.claimed.requestId}`,
            w.sender.cookie,
          )
        ).html,
      ),
    );
    expect(FORBIDDEN_WORDS.test(confirmation)).toBe(false);
    const contacts = (await browse("/contacts", w.sender.cookie)).html;
    const start = contacts.indexOf("<h2>Invitations avec un message</h2>");
    expect(start).toBeGreaterThan(-1);
    const section = visible(
      contacts.slice(start, contacts.indexOf("</section>", start)),
    );
    expect(FORBIDDEN_WORDS.test(section)).toBe(false);

    const texts: string[] = [
      w.pending.text,
      invitationServiceLimitText(),
      invitationsClosedText("HopBrief", BASE),
    ];
    // Another brief to a pending address, a brief to an accepted one, and the list.
    texts.push(
      (
        await callTool(w.sender.token, "send_message", {
          to: w.pending.address,
          ...sampleBrief("deuxieme"),
        })
      ).text,
    );
    texts.push(
      (
        await callTool(w.sender.token, "send_message", {
          to: w.claimed.address,
          ...sampleBrief("troisieme"),
        })
      ).text,
    );
    texts.push((await callTool(w.sender.token, "list_sent", {})).text);
    for (const text of texts) {
      expect(FORBIDDEN_WORDS.test(text), text.slice(0, 60)).toBe(false);
    }
  });
});

describe("button order and colours (gate 14)", () => {
  const order = (html: string, first: string, second: string): boolean => {
    const a = html.indexOf(first);
    const b = html.indexOf(second);
    return a >= 0 && b >= 0 && a < b;
  };

  it("puts the refusal before the acceptance on the decision page, both the same size", async () => {
    const { html } = await browse(`/i/${w.proven.token}`, w.proven.cookie);
    expect(
      order(html, "Refuser l&#39;invitation", "Accepter l&#39;invitation"),
    ).toBe(true);
    const refuse = /<a[^>]*>Refuser l&#39;invitation/.exec(html)?.[0] ?? "";
    expect(refuse).toContain("btn--secondary");
    expect(refuse).not.toMatch(/danger/);
  });

  it("puts the way back before the submit on the refuse and report pages", async () => {
    for (const [path, cookie] of [
      [`/i/${w.pending.token}/refuser`, undefined],
      [`/i/${w.proven.token}/refuser`, w.proven.cookie],
      [`/i/${w.pending.token}/signaler`, undefined],
      [`/i/${w.proven.token}/signaler`, w.proven.cookie],
    ] as const) {
      const { html } = await browse(path, cookie);
      expect(order(html, "Revenir à l&#39;invitation", "<button"), path).toBe(
        true,
      );
      expect(html.includes("btn--danger"), path).toBe(false);
    }
  });

  it("puts the refusal before the confirmation on the sender's page, the refusal never red", async () => {
    const { html } = await browse(
      `/contacts/demandes/${w.claimed.requestId}`,
      w.sender.cookie,
    );
    expect(
      order(html, "Refuser cette demande</", "Confirmer ce contact</"),
    ).toBe(true);
    expect(html.includes("btn--danger")).toBe(false);
  });

  it("puts « Garder l'invitation » before the one solid danger button of the retire page, and no danger elsewhere", async () => {
    const retire = await browse(
      `/partager/${w.pending.invitationId}/retirer`,
      w.sender.cookie,
    );
    expect(order(retire.html, "Garder l&#39;invitation", "btn--danger")).toBe(
      true,
    );
    expect((retire.html.match(/btn--danger\b/g) ?? []).length).toBe(1);
    const others: [string, string | undefined][] = [
      [`/i/${w.pending.token}`, undefined],
      [`/i/${w.proven.token}`, w.proven.cookie],
      [`/i/${w.blocked.token}`, w.blocker.cookie],
      ["/invitation", undefined],
      ["/invitation-fermee?motif=refusee", undefined],
      [`/premiers-pas/${w.claimed.invitationId}`, w.claimed.cookie],
      [`/premiers-pas/${w.confirmed.invitationId}`, w.confirmed.cookie],
      [`/partager/${w.pending.invitationId}`, w.sender.cookie],
      [`/partager/${w.revoked.id}`, w.sender.cookie],
      ["/contacts", w.sender.cookie],
    ];
    for (const [path, cookie] of others) {
      const { html } = await browse(path, cookie);
      expect(html.includes("btn--danger"), path).toBe(false);
    }
  });
});

describe("a double submit has one effect (UI-SPEC double submit row, T-06-60)", () => {
  async function twice(
    path: string,
    fields: Record<string, string>,
    cookie?: string,
  ): Promise<Response[]> {
    return Promise.all([
      post(path, fields, { cookie }),
      post(path, fields, { cookie }),
    ]);
  }

  async function count(sql: string, ...binds: unknown[]): Promise<number> {
    const row = await env.DB.prepare(sql)
      .bind(...binds)
      .first<{ n: number }>();
    return Number(row?.n ?? 0);
  }

  it("accepts once: one request row, one notification, one redirect for both", async () => {
    const invitee = freshEmail("p6g-acc");
    const seeded = await seedInvitation({
      senderId: s2.id,
      address: invitee,
      createdAt: Date.now() - 3 * DAY,
    });
    tokens.push(seeded.token);
    const cookie = await proveMailbox(seeded.token, invitee, "Alix Double");
    const results = await twice(`/i/${seeded.token}/accepter`, {}, cookie);
    const [a, b] = results;
    expect(a?.status).toBe(303);
    expect(b?.status).toBe(303);
    expect(location(a as Response)).toBe(location(b as Response));
    expect(location(a as Response)).toMatch(/^\/premiers-pas\/[0-9a-f]{32}$/);
    const row = await invitationRow(seeded.id);
    expect(row?.state).toBe("claimed");
    expect(
      await count(
        "SELECT count(*) AS n FROM contact_invitation WHERE id = ?1",
        row?.request_id,
      ),
    ).toBe(1);
    expect(
      await count(
        "SELECT count(*) AS n FROM notification WHERE kind = 'contact_request' AND ref_id = ?1",
        row?.request_id,
      ),
    ).toBe(1);
    // A replay later lands on the same page.
    const later = await acceptInvitation(cookie, seeded.token);
    expect(location(later)).toBe(location(a as Response));
  });

  it("refuses once and replays on the stable outcome", async () => {
    const seeded = await seedInvitation({
      senderId: s2.id,
      createdAt: Date.now() - 3 * DAY,
    });
    addressesNeverProven.push(seeded.address);
    tokens.push(seeded.token);
    const [a, b] = await twice(`/i/${seeded.token}/refuser`, {});
    expect(a?.status).toBe(303);
    expect(location(a as Response)).toBe(location(b as Response));
    expect(location(a as Response)).toMatch(
      /^\/invitation-fermee\?motif=refusee/,
    );
    expect((await invitationRow(seeded.id))?.state).toBe("declined");
    expect(
      await count(
        "SELECT count(*) AS n FROM invitation_report WHERE invitation_id = ?1",
        seeded.id,
      ),
    ).toBe(0);
    const later = await post(`/i/${seeded.token}/refuser`, {});
    expect(later.status).toBeLessThan(500);
  });

  it("reports once: one report row", async () => {
    const seeded = await seedInvitation({
      senderId: s2.id,
      createdAt: Date.now() - 3 * DAY,
    });
    addressesNeverProven.push(seeded.address);
    tokens.push(seeded.token);
    const [a, b] = await twice(`/i/${seeded.token}/signaler`, {
      reason: "spam",
    });
    expect(a?.status).toBe(303);
    expect(location(a as Response)).toBe(location(b as Response));
    expect(
      await count(
        "SELECT count(*) AS n FROM invitation_report WHERE invitation_id = ?1",
        seeded.id,
      ),
    ).toBe(1);
    expect((await invitationRow(seeded.id))?.state).toBe("reported");
  });

  it("retires once and erases the held brief once", async () => {
    const address = freshEmail("p6g-retire");
    addressesNeverProven.push(address);
    const invited = await inviteByTool(s2, address, BRIEF_CANARY);
    tokens.push(invited.token);
    const [a, b] = await twice(
      `/partager/${invited.invitationId}/retirer`,
      {},
      s2.cookie,
    );
    for (const response of [a, b]) {
      expect(response?.status).toBe(303);
      expect([
        "/contacts?msg=invitation-retiree",
        `/partager/${invited.invitationId}`,
      ]).toContain(location(response as Response));
    }
    const row = await invitationRow(invited.invitationId);
    expect(row?.state).toBe("revoked");
    expect(row?.ciphertext).toBeNull();
    expect(row?.wrap).toBeNull();
  });

  it("confirms once: two contact rows and one released brief", async () => {
    const claim = await claimByTool(s2, {
      canary: BRIEF_CANARY,
      name: "Cléo Double",
    });
    tokens.push(claim.token);
    const [a, b] = await twice(
      `/contacts/demandes/${claim.requestId}/confirmer`,
      {},
      s2.cookie,
    );
    expect(a?.status).toBe(303);
    expect(b?.status).toBeLessThan(500);
    expect(
      await count(
        `SELECT count(*) AS n FROM contact
          WHERE (owner_id = ?1 AND contact_user_id = ?2) OR (owner_id = ?2 AND contact_user_id = ?1)`,
        s2.id,
        claim.inviteeId,
      ),
    ).toBe(2);
    expect(
      await count(
        "SELECT count(*) AS n FROM message WHERE id = ?1",
        claim.messageId,
      ),
    ).toBe(1);
    expect((await invitationRow(claim.invitationId))?.state).toBe("confirmed");
  });

  it("refuses a claim once: the invitation ends, the brief is erased and nobody becomes a contact", async () => {
    const claim = await claimByTool(s2, {
      canary: BRIEF_CANARY,
      name: "Dan Double",
    });
    tokens.push(claim.token);
    const [a, b] = await twice(
      `/contacts/demandes/${claim.requestId}/refuser`,
      {},
      s2.cookie,
    );
    expect(a?.status).toBe(303);
    expect(b?.status).toBeLessThan(500);
    const row = await invitationRow(claim.invitationId);
    expect(row?.state).toBe("sender_declined");
    expect(row?.ciphertext).toBeNull();
    expect(
      await count(
        `SELECT count(*) AS n FROM contact WHERE owner_id = ?1 AND contact_user_id = ?2`,
        s2.id,
        claim.inviteeId,
      ),
    ).toBe(0);
  });

  it("answers two proof requests with the same page and counts every code it sent", async () => {
    const target = await seedInvitation({
      senderId: s2.id,
      createdAt: Date.now() - 3 * DAY,
    });
    tokens.push(target.token);
    const [a, b] = await twice(`/i/${target.token}/code`, {
      email: target.address,
    });
    const [bodyA, bodyB] = [await a?.text(), await b?.text()];
    expect(a?.status).toBe(200);
    expect(b?.status).toBe(200);
    expect(
      unify(bodyA ?? "", [target.address]) ===
        unify(bodyB ?? "", [target.address]),
    ).toBe(true);
    const row = await invitationRow(target.id);
    expect(row?.state).toBe("pending");
    expect(row?.otp_sends).toBeGreaterThanOrEqual(1);
    expect(row?.otp_sends).toBeLessThanOrEqual(2);
  });
});

describe("phase 6 adds four CSS classes, no token and no icon", () => {
  it("serves a stylesheet whose class set is the phase-6 set and whose header carries the phase-6 stamp once", async () => {
    const response = await SELF.fetch(`${BASE}/assets/relay.css`);
    expect(response.status).toBe(200);
    const css = await response.text();
    // Compared with the one class-set definition (single definition since 07-01).
    expect(classSetOf(css)).toEqual(CURRENT_CSS_CLASSES);
    const stamp =
      "/* phase 6: no new token · no new colour · component added: ChoiceField (radio, checkbox) · Field variant: invite-code (Geist sans, tabular-nums; mono slots unchanged) · pre-emit critique: P4 H4 E4 S4 R5 V4 */";
    expect(css).toContain(stamp);
    expect(css.split("phase 6: no new token").length - 1).toBe(1);
    expect(css.indexOf(stamp)).toBeLessThan(css.indexOf("/* Tokens."));
    // The phase-5 stamp is untouched.
    expect(css).toContain(
      "/* phase 5: no new token · no new class · icons added: undo-2, ban · pre-emit critique: P4 H4 E4 S4 R5 V4 */",
    );
  });

  it("has exactly the icon names of phase 5", () => {
    const NAMES = {
      info: true,
      "alert-circle": true,
      "check-circle": true,
      check: true,
      "external-link": true,
      "chevron-down": true,
      mail: true,
      clock: true,
      x: true,
      download: true,
      user: true,
      "undo-2": true,
      ban: true,
    } satisfies Record<IconName, true>;
    expect(Object.keys(NAMES)).toHaveLength(13);
    for (const name of Object.keys(NAMES)) {
      const html = String(Icon({ name: name as IconName }).toString());
      expect(html, name).toContain('aria-hidden="true"');
    }
  });
});

describe("nothing sensitive rests in clear (T-06-56)", () => {
  it("holds no invited address, link token, backup code or brief text in any column of any table, before and after the hourly run", async () => {
    // The failure branches before the scan: a wrong code, a wrong address typed on a link.
    await post("/invitation", { code: "ZZZZ-ZZZZ-ZZZZ" });
    const typed = freshEmail("p6g-wrong");
    addressesNeverProven.push(typed);
    await post(`/i/${w.pending.token}/code`, { email: typed });

    const unformatted = codes.map((code) => code.replaceAll("-", ""));
    const needles = [
      ...addressesNeverProven,
      ...tokens,
      ...codes,
      ...unformatted,
      BRIEF_CANARY,
      "Lancement du site",
    ];
    expect(needles.length).toBeGreaterThan(30);
    expect(await scanAllTables(needles)).toEqual([]);
    // Control: the scan does find a value that is in a table (the digest of a live link).
    expect(
      (await scanAllTables([await sha256Hex(w.pending.token)])).length,
    ).toBeGreaterThan(0);

    // The hourly run a month on erases and purges; nothing it leaves is in clear either.
    await runEgressMaintenance(env.DB, Date.now() + 31 * DAY);
    expect(await scanAllTables(needles)).toEqual([]);
  });
});

// Last in the file on purpose: the breaker seeds a full hour of invitations service-wide.
describe("the suspension and the global breaker read alike (B3)", () => {
  it("gives one text to the tool, the /contacts helper and the /confirmer row", async () => {
    const suspended = await accountWithClaude("p6g-susp", "Suzanne Suspendue");
    const breakerHit = await accountWithClaude("p6g-brk", "Basile Plafonné");
    await ageAccount(suspended.id);
    await ageAccount(breakerHit.id);

    // A row in each section, so that the helper line of both is on the page.
    await seedInvitation({
      senderId: breakerHit.id,
      createdAt: Date.now() - 3 * DAY,
    });
    // Two held sends, one per account (a tainted session holds the send for the web).
    const hold = async (account: ClaudeAccount): Promise<string> => {
      await taintAccount(account.id);
      const call = await callTool(account.token, "send_message", {
        to: "Destinataire",
        to_email: freshEmail("p6g-held"),
        ...sampleBrief(),
      });
      const id = /\/confirmer\/([0-9a-f]{32})$/.exec(
        String(call.structured?.confirmationUrl ?? ""),
      )?.[1];
      if (!id) {
        throw new Error(`the send was not held: ${call.text}`);
      }
      return id;
    };
    const heldSuspended = await hold(suspended);
    const heldBreaker = await hold(breakerHit);

    // Three reports against the first: suspended.
    for (let index = 0; index < INVITE_LIMITS.reportsToSuspend; index += 1) {
      const seeded = await seedInvitation({
        senderId: suspended.id,
        createdAt: Date.now() - 3 * DAY,
      });
      await env.DB.prepare(
        "INSERT INTO invitation_report (invitation_id, sender_id, reason, created_at) VALUES (?1, ?2, 'spam', ?3)",
      )
        .bind(seeded.id, suspended.id, Date.now())
        .run();
    }
    const contactsSuspended = await browse("/contacts", suspended.cookie);
    const confirmSuspended = await post(
      `/confirmer/${heldSuspended}/envoyer`,
      {},
      { cookie: suspended.cookie },
    );
    const suspendedPage = await confirmSuspended.text();

    // A full hour of creations service-wide: the breaker.
    const crowd = await accountWithClaude("p6g-crowd", "Foule");
    await ageAccount(crowd.id);
    for (let index = 0; index < INVITE_LIMITS.globalPerHour; index += 1) {
      await seedInvitation({
        senderId: crowd.id,
        createdAt: Date.now() - 1000 - index,
      });
    }
    const contactsBreaker = await browse("/contacts", breakerHit.cookie);
    const confirmBreaker = await post(
      `/confirmer/${heldBreaker}/envoyer`,
      {},
      { cookie: breakerHit.cookie },
    );
    const breakerPage = await confirmBreaker.text();

    const limit = invitationServiceLimitText();
    const helper = (html: string): string => {
      const start = html.indexOf("<h2>Invitations avec un message</h2>");
      const section = html.slice(start, html.indexOf("</section>", start));
      return visible(
        /<p class="caption">([\s\S]*?)<\/p>/.exec(section)?.[1] ?? "",
      );
    };
    expect(helper(contactsSuspended.html)).toContain(
      "Les invitations ne sont pas disponibles pour votre compte pour le moment.",
    );
    expectSame(
      "/contacts helper",
      helper(contactsSuspended.html),
      helper(contactsBreaker.html),
    );
    expect(confirmSuspended.status).toBe(confirmBreaker.status);
    const row = (html: string): string => visible(mainOf(html));
    const unifiedPages = (html: string): string =>
      row(html)
        .replace(/Alice|Suzanne Suspendue|Basile Plafonné/g, "{NAME}")
        // The heading-size address is two boxes (EmailAddress): visible() puts a space between.
        .replace(/p6g-(?:held|susp|brk)-[\w-]+ ?@relay\.invalid/g, "{ADDRESS}");
    expectSame(
      "/confirmer row",
      unifiedPages(suspendedPage),
      unifiedPages(breakerPage),
    );
    expect(FORBIDDEN_WORDS.test(row(suspendedPage))).toBe(false);
    // The tool text of the breaker, for the account that now hits it.
    const direct = await callTool(crowd.token, "send_message", {
      to: freshEmail("p6g-direct"),
      ...sampleBrief("direct"),
    });
    expect(direct.isError).toBe(true);
    expect(direct.text).toBe(limit);
    expect(h1Of(breakerPage).length).toBeGreaterThan(0);
  }, 120_000);
});
