// Read-time expiry on every invitation surface, and the erasure of every closing path (plan 06-11,
// INV-01, INV-03; UI-SPEC D77, gate 9b and the « UI Considerations » time and erase rows; research
// Pitfall 9). With a fake clock set at expires_at and BEFORE the hourly run (stored states still
// pending and claimed) every sender page, list and tool and every page and POST of the invited
// person says the invitation is over and writes nothing; after the hourly run every render is
// identical. Each way an invitation can end leaves no decryptable copy of the held brief anywhere.
// Large HTML strings are compared as booleans, never as a diff.
import {
  createExecutionContext,
  SELF,
  waitOnExecutionContext,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import worker from "../src/index.ts";
import { listSentForModel } from "../src/mcp/tools/list-sent.ts";
import { BASE } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  callTool,
  countRows,
  sampleBrief,
} from "./helpers/phase3.ts";
import { tableSnapshot } from "./helpers/phase4.ts";
import {
  ageAccount,
  allTables,
  type BriefInvitationRow,
  type ClaimedByTool,
  claimByTool,
  type InvitedByTool,
  invitationRow,
  inviteByTool,
  mailsTo,
  proveMailbox,
  scanAllTables,
} from "./helpers/phase6.ts";
import {
  decode,
  freshEmail,
  freshIp,
  h1Of,
  page,
  post,
} from "./helpers/signin.ts";

const NEUTRAL = "Cette invitation a pris fin";
const NBSP = String.fromCharCode(0xa0);
const CODE_SHAPE =
  /[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}/;
const SERVER_BASE = env.PUBLIC_BASE_URL.replace(/\/+$/, "");

afterEach(() => {
  vi.useRealTimers();
});

function setClock(ms: number): void {
  if (!vi.isFakeTimers()) {
    vi.useFakeTimers({ toFake: ["Date"] });
  }
  vi.setSystemTime(ms);
}

function visible(html: string): string {
  return decode(html.replace(/<[^>]+>/g, " "))
    .replaceAll(NBSP, " ")
    .replace(/\s+/g, " ");
}

function iso(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}

interface Answer {
  status: number;
  location: string;
  html: string;
}

// A request with its own client address, so that the per-address limits of the invitation routes
// never answer in place of the page under test.
async function call(
  method: "GET" | "POST",
  path: string,
  options: { cookie?: string; fields?: Record<string, string> } = {},
): Promise<Answer> {
  const headers: Record<string, string> = { "CF-Connecting-IP": freshIp() };
  if (options.cookie) {
    headers.Cookie = options.cookie;
  }
  if (method === "POST") {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    headers.Origin = BASE;
  }
  const response = await SELF.fetch(`${BASE}${path}`, {
    method,
    redirect: "manual",
    headers,
    ...(method === "POST"
      ? { body: new URLSearchParams(options.fields ?? {}).toString() }
      : {}),
  });
  return {
    status: response.status,
    location: response.headers.get("Location") ?? "",
    html: await response.text(),
  };
}

// The <li class="row card"> of a list page that links to `href`, as visible text.
function rowOf(html: string, href: string): string | undefined {
  const row = html
    .split('<li class="row card">')
    .slice(1)
    .find((item) => item.includes(`href="${href}"`));
  return row === undefined ? undefined : visible(row);
}

async function runScheduled(): Promise<void> {
  const ctx = createExecutionContext();
  await worker.scheduled(
    {
      scheduledTime: Date.now(),
      cron: "17 * * * *",
      noRetry() {},
    } as ScheduledController,
    env,
    ctx,
  );
  await waitOnExecutionContext(ctx);
}

function bytesOf(value: unknown): Uint8Array {
  return Array.isArray(value)
    ? new Uint8Array(value as number[])
    : new Uint8Array(value as ArrayBuffer);
}

describe("gate 9b: every surface at the second an invitation runs out", {
  timeout: 180_000,
}, () => {
  let alice: ClaudeAccount;
  let pending: InvitedByTool;
  let pendingAddress: string;
  let pendingCookie: string;
  let claimed: ClaimedByTool;
  let soon: number;
  let tables: string[];

  beforeAll(async () => {
    alice = await accountWithClaude("invexp-a", "Alice Expire");
    await ageAccount(alice.id);
    pendingAddress = freshEmail("exp-pending");
    pending = await inviteByTool(alice, pendingAddress, "CANARI-EXP-P");
    // The invited person has proven the mailbox and has a session, but has not accepted.
    pendingCookie = await proveMailbox(
      pending.token,
      pendingAddress,
      "Paul Invité",
    );
    claimed = await claimByTool(alice, { canary: "CANARI-EXP-C" });
    tables = (await allTables()).filter((name) => name !== "rate_bucket");
  });

  // Both invitations run out at the same instant, five minutes from now: the Worker clock is moved
  // to that instant, never further, so that no session or token of the test has expired itself.
  async function arm(): Promise<void> {
    soon = Date.now() + 300_000;
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE brief_invitation SET expires_at = ?2 WHERE id IN (?1, ?3)",
      ).bind(pending.invitationId, soon, claimed.invitationId),
      env.DB.prepare(
        "UPDATE contact_invitation SET expires_at = ?2 WHERE id = ?1",
      ).bind(claimed.requestId, soon),
    ]);
  }

  // Every request of the gate list, run against the same instant. Returns what each one answered.
  async function probes(): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    const record = (key: string, answer: Answer) => {
      out[key] = `${answer.status}|${answer.location}|${answer.html}`;
    };
    const A = alice.cookie;
    for (const [name, entry] of [
      ["pending", pending.invitationId],
      ["claimed", claimed.invitationId],
    ] as const) {
      record(
        `partager ${name}`,
        await call("GET", `/partager/${entry}`, { cookie: A }),
      );
      record(
        `retirer GET ${name}`,
        await call("GET", `/partager/${entry}/retirer`, { cookie: A }),
      );
      record(
        `retirer POST ${name}`,
        await call("POST", `/partager/${entry}/retirer`, { cookie: A }),
      );
    }
    const request = `/contacts/demandes/${claimed.requestId}`;
    record("P44 GET", await call("GET", request, { cookie: A }));
    record(
      "P44 confirmer",
      await call("POST", `${request}/confirmer`, { cookie: A }),
    );
    record(
      "P44 refuser",
      await call("POST", `${request}/refuser`, { cookie: A }),
    );
    record("contacts", await call("GET", "/contacts", { cookie: A }));
    record("envois", await call("GET", "/envois", { cookie: A }));
    record(
      "envois pending",
      await call("GET", `/envois/${pending.messageId}`, { cookie: A }),
    );
    record(
      "envois claimed",
      await call("GET", `/envois/${claimed.messageId}`, { cookie: A }),
    );
    out.list_sent = (
      (
        await listSentForModel({
          db: env.DB,
          userId: alice.id,
          now: Date.now(),
          base: SERVER_BASE,
        })
      ).content[0] as { text: string }
    ).text;
    const mailsBefore = mailsTo(pendingAddress);
    for (const [name, token, cookie] of [
      ["pending", pending.token, pendingCookie],
      ["claimed", claimed.token, claimed.cookie],
    ] as const) {
      record(`i GET anon ${name}`, await call("GET", `/i/${token}`));
      record(
        `i GET session ${name}`,
        await call("GET", `/i/${token}`, { cookie }),
      );
      record(
        `i code ${name}`,
        await call("POST", `/i/${token}/code`, {
          fields: {
            email: name === "pending" ? pendingAddress : claimed.address,
          },
        }),
      );
      record(
        `i accepter ${name}`,
        await call("POST", `/i/${token}/accepter`, { cookie }),
      );
      for (const action of ["refuser", "signaler"]) {
        record(
          `i GET ${action} ${name}`,
          await call("GET", `/i/${token}/${action}`, { cookie }),
        );
        record(
          `i POST ${action} ${name}`,
          await call("POST", `/i/${token}/${action}`, {
            cookie,
            fields: { reason: "spam" },
          }),
        );
      }
    }
    expect(mailsTo(pendingAddress), "no code is sent").toBe(mailsBefore);
    record(
      "P39 pending",
      await call("POST", "/invitation", { fields: { code: pending.code } }),
    );
    record(
      "P39 claimed",
      await call("POST", "/invitation", { fields: { code: claimed.code } }),
    );
    record(
      "P39 unknown",
      await call("POST", "/invitation", { fields: { code: "ZZZZ-ZZZZ-ZZZZ" } }),
    );
    record(
      "P36",
      await call("GET", `/premiers-pas/${claimed.invitationId}`, {
        cookie: claimed.cookie,
      }),
    );
    return out;
  }

  it("serves every surface live before the invitation runs out (positive control)", async () => {
    await arm();
    const share = await page(`/partager/${pending.invitationId}`, alice.cookie);
    expect(h1Of(share.html)).toBe("Transmettre votre invitation");
    expect(share.html.includes(`/i/${pending.token}`)).toBe(true);
    expect(share.html.includes(pending.code)).toBe(true);
    const contacts = await page("/contacts", alice.cookie);
    expect(contacts.html.includes("<h2>Demandes à confirmer</h2>")).toBe(true);
    const landing = await call("GET", `/i/${pending.token}`);
    expect(landing.status).toBe(200);
    expect(landing.html.includes(NEUTRAL)).toBe(false);
    const guide = await page(
      `/premiers-pas/${claimed.invitationId}`,
      claimed.cookie,
    );
    expect(h1Of(guide.html)).toBe("Encore une étape, côté expéditeur");
  });

  it("tells the truth on every surface once expires_at has passed, before the hourly run, and writes nothing", async () => {
    setClock(soon);
    const before = await tableSnapshot(tables);
    const first = await probes();
    expect((await tableSnapshot(tables)) === before).toBe(true);
    // The stored rows still read pending and claimed: only the clock says otherwise.
    expect((await invitationRow(pending.invitationId))?.state).toBe("pending");
    expect((await invitationRow(claimed.invitationId))?.state).toBe("claimed");

    const body = (key: string) =>
      first[key]?.split("|").slice(2).join("|") ?? "";
    const status = (key: string) => Number(first[key]?.split("|")[0]);
    const location = (key: string) => first[key]?.split("|")[1] ?? "";

    // P42: the expired variant, with nothing to share, copy or retire.
    for (const [name, invitation] of [
      ["pending", pending],
      ["claimed", claimed],
    ] as const) {
      const html = body(`partager ${name}`);
      expect(status(`partager ${name}`), name).toBe(200);
      expect(h1Of(html), name).toBe("Invitation expirée");
      expect(visible(html).includes("Expirée"), name).toBe(true);
      expect(/\/i\/[0-9a-f]{40}/.test(html), name).toBe(false);
      expect(CODE_SHAPE.test(html), name).toBe(false);
      expect(html.includes(invitation.code), name).toBe(false);
      expect(html.includes("wa.me"), name).toBe(false);
      expect(html.includes("mailto:"), name).toBe(false);
      expect(html.includes("/retirer"), name).toBe(false);
      expect(html.includes("/contacts/demandes/"), name).toBe(false);
      // P43: both verbs land on the expired P42 and change nothing.
      for (const verb of ["GET", "POST"]) {
        expect(status(`retirer ${verb} ${name}`), `${verb} ${name}`).toBe(303);
        expect(location(`retirer ${verb} ${name}`), `${verb} ${name}`).toBe(
          `/partager/${invitation.invitationId}`,
        );
      }
    }
    // P44: the request page and both decisions land on the expired P42.
    for (const key of ["P44 GET", "P44 confirmer", "P44 refuser"]) {
      expect(status(key), key).toBe(303);
      expect(location(key), key).toBe(`/partager/${claimed.invitationId}`);
    }
    // /contacts: « Expirée », no request waiting, nothing to examine or to pass on.
    const contacts = body("contacts");
    expect(contacts.includes("<h2>Demandes à confirmer</h2>")).toBe(false);
    expect(contacts.includes(claimed.address)).toBe(false);
    expect(contacts.includes("/contacts/demandes/")).toBe(false);
    for (const invitation of [pending, claimed]) {
      const row = rowOf(contacts, `/partager/${invitation.invitationId}`);
      expect(row?.includes("Expirée"), invitation.invitationId).toBe(true);
      expect(row?.includes("Voir l'invitation"), invitation.invitationId).toBe(
        true,
      );
      expect(row?.includes("Transmettre l'invitation")).toBe(false);
      expect(row?.includes("Examiner la demande")).toBe(false);
    }
    // /envois and /envois/:id: the expired rendering, « Effacé », nothing to recall.
    for (const invitation of [pending, claimed]) {
      expect(
        rowOf(body("envois"), `/envois/${invitation.messageId}`)?.includes(
          "Expirée",
        ),
        invitation.messageId,
      ).toBe(true);
    }
    for (const name of ["pending", "claimed"]) {
      const text = visible(body(`envois ${name}`));
      expect(status(`envois ${name}`), name).toBe(200);
      expect(text.includes("Expirée"), name).toBe(true);
      expect(text.includes("Effacé"), name).toBe(true);
      expect(text.includes("Ce brief est retenu"), name).toBe(false);
      expect(text.includes("Rappeler ce message"), name).toBe(false);
    }
    // list_sent: the expired phrase, no link, no code.
    for (const invitation of [pending, claimed]) {
      const line = first.list_sent
        ?.split("\n")
        .find((entry) => entry.includes(invitation.messageId));
      expect(
        line?.endsWith(`État : invitation expirée le ${iso(soon)}.`),
        invitation.messageId,
      ).toBe(true);
    }
    expect(/\/i\/[0-9a-f]{40}/.test(first.list_sent ?? "")).toBe(false);
    expect(CODE_SHAPE.test(first.list_sent ?? "")).toBe(false);
    // Every /i/:token page and POST: the neutral ended page, nothing else.
    for (const key of Object.keys(first).filter((name) =>
      name.startsWith("i "),
    )) {
      expect(status(key), key).toBe(404);
      expect(h1Of(body(key)), key).toBe(NEUTRAL);
      expect(body(key).includes("CANARI-EXP"), key).toBe(false);
    }
    // P39: the uniform error, the one of a code that does not exist.
    for (const key of ["P39 pending", "P39 claimed"]) {
      expect(status(key), key).toBe(400);
      expect(first[key] === first["P39 unknown"], key).toBe(true);
    }
    // P36: variant E, the neutral ending of the invited person's guide.
    expect(status("P36")).toBe(200);
    expect(h1Of(body("P36"))).toBe(NEUTRAL);

    // Then the hourly run: the storage catches up, and not one render changes.
    await runScheduled();
    expect((await invitationRow(pending.invitationId))?.state).toBe("expired");
    expect((await invitationRow(claimed.invitationId))?.state).toBe("expired");
    const second = await probes();
    const changed = Object.keys(first).filter(
      (key) => first[key] !== second[key],
    );
    expect(changed).toEqual([]);
  });
});

describe("send_message after the invitation ran out", {
  timeout: 120_000,
}, () => {
  it("creates a new invitation for the same address, and ends the old one in the same batch", async () => {
    const sender = await accountWithClaude("invexp-new", "Nina Nouvelle");
    await ageAccount(sender.id);
    const address = freshEmail("exp-again");
    const first = await inviteByTool(sender, address, "CANARI-OLD");
    const soon = Date.now() + 300_000;
    await env.DB.prepare(
      "UPDATE brief_invitation SET expires_at = ?2 WHERE id = ?1",
    )
      .bind(first.invitationId, soon)
      .run();
    setClock(soon);
    const answer = await callTool(sender.token, "send_message", {
      to: address,
      ...sampleBrief("CANARI-NEW"),
    });
    const token = /\/i\/([0-9a-f]{40})/.exec(answer.text)?.[1];
    expect(answer.isError).toBe(false);
    expect(token).toBeDefined();
    expect(token).not.toBe(first.token);
    const old = await invitationRow(first.invitationId);
    expect(old?.state).toBe("expired");
    expect(old?.ciphertext).toBeNull();
    expect(old?.wrap).toBeNull();
    expect(
      await countRows(
        "brief_invitation",
        "sender_id = ?1 AND state = 'pending'",
        [sender.id],
      ),
    ).toBe(1);
  });
});

describe("a page left open past the validity", { timeout: 120_000 }, () => {
  it("lands the invitee on the neutral page and the sender on the expired share page, writing nothing", async () => {
    const sender = await accountWithClaude("invexp-open", "Olga Ouverte");
    await ageAccount(sender.id);
    const address = freshEmail("exp-open");
    const invited = await inviteByTool(sender, address, "CANARI-OPEN");
    const cookie = await proveMailbox(invited.token, address, "Oscar Ouvert");
    // The pages are opened while the invitation is live and show an absolute date.
    const shown = await page(
      `/partager/${invited.invitationId}`,
      sender.cookie,
    );
    expect(visible(shown.html)).toContain("Lien valable jusqu'au");
    const landing = await call("GET", `/i/${invited.token}`, { cookie });
    expect(visible(landing.html)).toContain("Lien valable jusqu'au");
    const soon = Date.now() + 300_000;
    await env.DB.prepare(
      "UPDATE brief_invitation SET expires_at = ?2 WHERE id = ?1",
    )
      .bind(invited.invitationId, soon)
      .run();
    setClock(soon);
    const tables = (await allTables()).filter((name) => name !== "rate_bucket");
    const before = await tableSnapshot(tables);
    // The invitee presses « Accepter » on the page they left open: the neutral page.
    const accepted = await call("POST", `/i/${invited.token}/accepter`, {
      cookie,
    });
    expect(accepted.status).toBe(404);
    expect(h1Of(accepted.html)).toBe(NEUTRAL);
    // The sender presses « Retirer » on the page they left open: the expired share page.
    const retired = await post(
      `/partager/${invited.invitationId}/retirer`,
      {},
      { cookie: sender.cookie },
    );
    expect(retired.status).toBe(303);
    expect(retired.headers.get("Location")).toBe(
      `/partager/${invited.invitationId}`,
    );
    expect((await tableSnapshot(tables)) === before).toBe(true);
  });
});

describe("a closed invitation leaves no decryptable copy of the brief", {
  timeout: 180_000,
}, () => {
  let bob: ClaudeAccount;

  beforeAll(async () => {
    bob = await accountWithClaude("invexp-erase", "Bob Efface");
    await ageAccount(bob.id);
  });

  // What the closing path must have destroyed, proven on the stored bytes themselves and on the
  // plain canary alike.
  async function expectErased(
    id: string,
    messageId: string,
    held: { cipher: Uint8Array; wrap: Uint8Array },
    canary: string,
    state: string,
  ): Promise<void> {
    const row = await invitationRow(id);
    expect(row?.state, state).toBe(state);
    expect(row?.ciphertext, state).toBeNull();
    expect(row?.wrap, state).toBeNull();
    expect(row?.wrap_ref, state).toBeNull();
    expect(row?.erased_at, state).not.toBeNull();
    expect(await countRows("message", "id = ?1", [messageId]), state).toBe(0);
    expect(
      await countRows("message_key", "message_id = ?1", [messageId]),
      state,
    ).toBe(0);
    expect(
      await scanAllTables([held.cipher, held.wrap, canary]),
      state,
    ).toEqual([]);
  }

  async function holding(
    id: string,
    canary: string,
  ): Promise<{ cipher: Uint8Array; wrap: Uint8Array }> {
    const row = (await invitationRow(id)) as BriefInvitationRow;
    const held = { cipher: bytesOf(row.ciphertext), wrap: bytesOf(row.wrap) };
    // Positive control: before the closing path the stored bytes are found in the row.
    const hits = await scanAllTables([held.cipher, held.wrap]);
    expect(hits).toContainEqual({
      table: "brief_invitation",
      column: "ciphertext",
    });
    expect(hits).toContainEqual({ table: "brief_invitation", column: "wrap" });
    expect(canary.length).toBeGreaterThan(0);
    return held;
  }

  it("erases the brief when the sender retires the invitation", async () => {
    const canary = "CANARI-ERASE-RETIRE";
    const invited = await inviteByTool(bob, freshEmail("erase-retire"), canary);
    const held = await holding(invited.invitationId, canary);
    const retired = await post(
      `/partager/${invited.invitationId}/retirer`,
      {},
      { cookie: bob.cookie },
    );
    expect(retired.status).toBe(303);
    await expectErased(
      invited.invitationId,
      invited.messageId,
      held,
      canary,
      "revoked",
    );
  });

  it("erases the brief when the sender refuses the request", async () => {
    const canary = "CANARI-ERASE-SENDER";
    const claim = await claimByTool(bob, { canary });
    const held = await holding(claim.invitationId, canary);
    const refused = await post(
      `/contacts/demandes/${claim.requestId}/refuser`,
      {},
      { cookie: bob.cookie },
    );
    expect(refused.status).toBe(303);
    await expectErased(
      claim.invitationId,
      claim.messageId,
      held,
      canary,
      "sender_declined",
    );
  });

  it("erases the brief when the invited person refuses", async () => {
    const canary = "CANARI-ERASE-INVITEE";
    const invited = await inviteByTool(
      bob,
      freshEmail("erase-invitee"),
      canary,
    );
    const held = await holding(invited.invitationId, canary);
    const refused = await call("POST", `/i/${invited.token}/refuser`);
    expect(refused.status).toBe(303);
    await expectErased(
      invited.invitationId,
      invited.messageId,
      held,
      canary,
      "declined",
    );
  });

  it("erases the brief when the invited person reports it", async () => {
    const canary = "CANARI-ERASE-REPORT";
    const invited = await inviteByTool(bob, freshEmail("erase-report"), canary);
    const held = await holding(invited.invitationId, canary);
    const reported = await call("POST", `/i/${invited.token}/signaler`, {
      fields: { reason: "spam" },
    });
    expect(reported.status).toBe(303);
    await expectErased(
      invited.invitationId,
      invited.messageId,
      held,
      canary,
      "reported",
    );
  });

  it("erases the brief when the hourly run expires the invitation", async () => {
    const canary = "CANARI-ERASE-EXPIRY";
    const invited = await inviteByTool(bob, freshEmail("erase-expiry"), canary);
    const held = await holding(invited.invitationId, canary);
    await env.DB.prepare(
      "UPDATE brief_invitation SET expires_at = ?2 WHERE id = ?1",
    )
      .bind(invited.invitationId, Date.now() - 1000)
      .run();
    await runScheduled();
    await expectErased(
      invited.invitationId,
      invited.messageId,
      held,
      canary,
      "expired",
    );
  });
});

describe("a released message that has run out", { timeout: 120_000 }, () => {
  it("leads « Lire le message ici » to the phase-5 expired page", async () => {
    const sender = await accountWithClaude("invexp-rel", "Rita Remise");
    await ageAccount(sender.id);
    const claim = await claimByTool(sender, { canary: "CANARI-RELEASED" });
    const confirmed = await post(
      `/contacts/demandes/${claim.requestId}/confirmer`,
      {},
      { cookie: sender.cookie },
    );
    expect(confirmed.status).toBe(303);
    const guide = await page(
      `/premiers-pas/${claim.invitationId}`,
      claim.cookie,
    );
    expect(
      guide.html.includes(
        `<a class="btn btn--secondary" href="/messages/${claim.messageId}">Lire le message ici</a>`,
      ),
    ).toBe(true);
    const soon = Date.now() + 120_000;
    await env.DB.prepare("UPDATE message SET expires_at = ?2 WHERE id = ?1")
      .bind(claim.messageId, soon)
      .run();
    setClock(soon);
    const read = await call("GET", `/messages/${claim.messageId}`, {
      cookie: claim.cookie,
    });
    expect(read.status).toBe(404);
    expect(h1Of(read.html)).toBe("Ce message a expiré");
    expect(read.html.includes("CANARI-RELEASED")).toBe(false);
  });
});
