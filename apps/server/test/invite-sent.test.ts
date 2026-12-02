// Invitations in the sender's history (plan 06-11, INV-01, UI-SPEC « /envois » deltas, D74, D77, B4):
// an invitation whose brief is still held is listed on /envois with the masked hint as title and the
// word of its state, has a detail page that points to the share page instead of offering a recall,
// and is one line of list_sent with the exact phrase of its state, no link and no code. Once the
// sender has confirmed the contact, the brief is a normal sent message. Nothing here writes, and
// the sealed bytes are never read. Large HTML strings are compared as booleans, never as a diff.
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { listSentForModel } from "../src/mcp/tools/list-sent.ts";
import { assertServerAuthoredText } from "./helpers/compromised-model.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  countRows,
} from "./helpers/phase3.ts";
import {
  readerPair,
  seedAcceptedMessage,
  tableSnapshot,
} from "./helpers/phase4.ts";
import {
  ageAccount,
  allTables,
  claimByTool,
  hintOf,
  invitationRow,
  mailsTo,
  plainAccount,
  seedClaimedInvitation,
  seedInvitation,
} from "./helpers/phase6.ts";
import { decode, h1Of, page, post } from "./helpers/signin.ts";

const BASE = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
const DAY = 24 * 3600 * 1000;
const BYTES_CANARY = "KANARIOCTETSENVOIS";
const RETAINED =
  "Ce brief est retenu dans une invitation : il n'est remis qu'après votre confirmation du contact.";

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
  return decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
}

function iso(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}

// The <li class="row card"> of a list page that links to `href`, as visible text; undefined when
// the page has no such row.
function rowText(html: string, href: string): string | undefined {
  const row = html
    .split('<li class="row card">')
    .slice(1)
    .find((item) => item.includes(`href="${href}"`));
  return row === undefined ? undefined : visible(row);
}

function rowHrefs(html: string): string[] {
  return html
    .split('<li class="row card">')
    .slice(1)
    .map((item) => /href="(\/envois\/[^"]+)"/.exec(item)?.[1] ?? "");
}

interface Seeded {
  id: string;
  messageId: string;
  address: string;
  hint: string;
  state: string;
  createdAt: number;
  expiresAt: number;
  claimedAt: number | null;
  resolvedAt: number | null;
}

let counter = 0;

// One invitation of the sender in the wanted stored state, with sealed bytes in it (a canary no
// page and no tool may read) and a distinct creation time, written straight to D1.
async function seed(
  sender: { id: string },
  state: string,
  options: {
    inert?: 0 | 1;
    silenced?: boolean;
    expiresAt?: number;
    claimer?: { id: string };
  } = {},
): Promise<Seeded> {
  counter += 1;
  const createdAt = Date.now() - 3 * DAY + counter * 1000;
  const expiresAt = options.expiresAt ?? createdAt + 14 * DAY;
  const common = {
    senderId: sender.id,
    address: `${state.replace("_", "")}-${counter}@relay.invalid`,
    createdAt,
    expiresAt,
    ...(options.inert === undefined ? {} : { inert: options.inert }),
  };
  let created: { id: string; address: string };
  if (state === "claimed") {
    if (!options.claimer) {
      throw new Error("a claimed invitation needs a claimer");
    }
    created = await seedClaimedInvitation({
      ...common,
      inviteeId: options.claimer.id,
      silenced: options.silenced ?? false,
      claimedAt: createdAt + 5000,
    });
  } else {
    created = await seedInvitation({ ...common, state });
  }
  const resolvedAt = [
    "declined",
    "reported",
    "sender_declined",
    "revoked",
  ].includes(state)
    ? createdAt + 9000
    : null;
  await env.DB.prepare(
    `UPDATE brief_invitation
        SET ciphertext = ?2, wrap = ?3, wrap_ref = 'kms:test', resolved_at = ?4
      WHERE id = ?1`,
  )
    .bind(
      created.id,
      new TextEncoder().encode(`${BYTES_CANARY}${created.id}`),
      new Uint8Array([1, 2, 3]),
      resolvedAt,
    )
    .run();
  const row = await invitationRow(created.id);
  return {
    id: created.id,
    messageId: row?.message_id ?? "",
    address: created.address,
    hint: hintOf(created.address),
    state,
    createdAt,
    expiresAt,
    claimedAt: row?.claimed_at ?? null,
    resolvedAt,
  };
}

function sentText(userId: string, now = Date.now()): Promise<string> {
  return listSentForModel({
    db: env.DB,
    userId,
    now,
    base: BASE,
  }).then((result) => (result.content[0] as { text: string }).text);
}

function lineOf(text: string, id: string): string {
  const line = text.split("\n").find((entry) => entry.includes(id));
  if (line === undefined) {
    throw new Error("the invitation is not listed");
  }
  return line;
}

function invitationLine(
  rank: number,
  entry: Seeded,
  phrase: string,
  size = 321,
): string {
  return `${rank}. Identifiant : ${entry.messageId}. À : adresse invitée ${entry.hint} (pas encore un contact). Envoyé le ${iso(entry.createdAt)}. ${size} caractères. État : ${phrase}.`;
}

describe("invitations in /envois, /envois/:id and list_sent", {
  timeout: 120_000,
}, () => {
  let alice: ClaudeAccount;
  let stranger: ClaudeAccount;
  let claimer: { id: string };
  let pending: Seeded;
  let inert: Seeded;
  let claimed: Seeded;
  let silenced: Seeded;
  let declined: Seeded;
  let reported: Seeded;
  let senderDeclined: Seeded;
  let revoked: Seeded;
  let expiredStored: Seeded;
  let overdue: Seeded;
  let released: Awaited<ReturnType<typeof claimByTool>>;
  let tables: string[];

  beforeAll(async () => {
    alice = await accountWithClaude("invsent-a", "Alice Envois");
    stranger = await accountWithClaude("invsent-b", "Bruno Étranger");
    await ageAccount(alice.id);
    claimer = await plainAccount("invsent-claimer");
    pending = await seed(alice, "pending");
    inert = await seed(alice, "pending", { inert: 1 });
    claimed = await seed(alice, "claimed", { claimer });
    silenced = await seed(alice, "claimed", { claimer, silenced: true });
    declined = await seed(alice, "declined");
    reported = await seed(alice, "reported");
    senderDeclined = await seed(alice, "sender_declined");
    revoked = await seed(alice, "revoked");
    expiredStored = await seed(alice, "expired", {
      expiresAt: Date.now() - DAY,
    });
    // Stored pending, but its time ran out: the hourly run has not passed.
    overdue = await seed(alice, "pending", { expiresAt: Date.now() - 1000 });
    released = await claimByTool(alice, { canary: "KANARIBRIEFENVOIS" });
    const confirmed = await post(
      `/contacts/demandes/${released.requestId}/confirmer`,
      {},
      { cookie: alice.cookie },
    );
    expect(confirmed.status).toBe(303);
    await vi.waitFor(() => expect(mailsTo(released.address)).toBe(2));
    tables = await allTables();
  });

  describe("/envois", () => {
    it("lists every unreleased invitation with the hint as title and the word of its state, newest first", async () => {
      const { response, html } = await page("/envois", alice.cookie);
      expect(response.status).toBe(200);
      const expected: Array<[Seeded, string]> = [
        [pending, "En attente"],
        [inert, "En attente"],
        [claimed, "À confirmer"],
        [silenced, "En attente"],
        [declined, "Refusée"],
        [reported, "Refusée"],
        [senderDeclined, "Non confirmée"],
        [revoked, "Retirée"],
        [expiredStored, "Expirée"],
        [overdue, "Expirée"],
      ];
      for (const [entry, word] of expected) {
        const text = rowText(html, `/envois/${entry.messageId}`);
        expect(text, entry.state).toBeDefined();
        expect(text?.includes(entry.hint), entry.state).toBe(true);
        expect(text?.includes(word), `${entry.state} ${word}`).toBe(true);
        expect(text?.includes("321 caractères"), entry.state).toBe(true);
        // Never the invited person's address, even once claimed.
        expect(html.includes(entry.address)).toBe(false);
      }
      // A silenced claim and an inert row read exactly as pending: no word of a claim.
      expect(rowText(html, `/envois/${silenced.messageId}`)).not.toContain(
        "À confirmer",
      );
      // A report is a refusal, byte for byte (B4).
      const refusal = (entry: Seeded) =>
        rowText(html, `/envois/${entry.messageId}`)
          ?.replaceAll(entry.hint, "{HINT}")
          .replace(
            /\d{1,2}(?:er)? \p{L}+ \d{4}( à \d{1,2}:\d{2})?/gu,
            "{DATE}",
          );
      expect(refusal(reported)).toBe(refusal(declined));
      // Newest first, the released message (created last) at the top.
      const hrefs = rowHrefs(html);
      expect(hrefs[0]).toBe(`/envois/${released.messageId}`);
      const order = [
        overdue,
        expiredStored,
        revoked,
        senderDeclined,
        reported,
        declined,
        silenced,
        claimed,
        inert,
        pending,
      ].map((entry) => hrefs.indexOf(`/envois/${entry.messageId}`));
      expect(order.every((index) => index > 0)).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
      // The sealed bytes are never read.
      expect(html.includes(BYTES_CANARY)).toBe(false);
    });

    it("lists the released brief as a normal sent message to the verified address", async () => {
      const { html } = await page("/envois", alice.cookie);
      const text = rowText(html, `/envois/${released.messageId}`);
      expect(text?.includes(released.address)).toBe(true);
      expect(text?.includes("Accepté")).toBe(true);
      expect(text?.includes("***@")).toBe(false);
      // The invitation row itself is gone from the list: one row for this message.
      expect(
        rowHrefs(html).filter((href) => href.endsWith(released.messageId)),
      ).toHaveLength(1);
    });

    it("writes nothing", async () => {
      const before = await tableSnapshot(tables);
      await page("/envois", alice.cookie);
      await page(`/envois/${pending.messageId}`, alice.cookie);
      expect((await tableSnapshot(tables)) === before).toBe(true);
    });
  });

  describe("/envois/:id", () => {
    it("says the brief is retained and points to the invitation instead of offering a recall", async () => {
      for (const entry of [pending, inert, claimed, silenced]) {
        const { response, html } = await page(
          `/envois/${entry.messageId}`,
          alice.cookie,
        );
        const text = visible(html);
        expect(response.status, entry.state).toBe(200);
        expect(h1Of(html)).toBe("Message envoyé");
        expect(text.includes(RETAINED), entry.state).toBe(true);
        expect(text.includes(entry.hint), entry.state).toBe(true);
        expect(
          html.includes(
            `<a class="btn btn--secondary" href="/partager/${entry.id}">`,
          ),
          entry.state,
        ).toBe(true);
        expect(text).toContain("Voir l'invitation");
        expect(text.includes("Rappeler ce message")).toBe(false);
        expect(html.includes("/rappeler")).toBe(false);
        expect(html.includes(entry.address)).toBe(false);
        expect(html.includes(BYTES_CANARY)).toBe(false);
      }
      // A silenced claim reads as pending.
      const silencedPage = visible(
        (await page(`/envois/${silenced.messageId}`, alice.cookie)).html,
      );
      expect(silencedPage.includes("À confirmer")).toBe(false);
      const claimedPage = visible(
        (await page(`/envois/${claimed.messageId}`, alice.cookie)).html,
      );
      expect(claimedPage.includes("À confirmer")).toBe(true);
    });

    it("shows the closed states without the retained-brief line and with « Effacé »", async () => {
      const closed: Array<[Seeded, string]> = [
        [declined, "Refusée"],
        [reported, "Refusée"],
        [senderDeclined, "Non confirmée"],
        [revoked, "Retirée"],
        [expiredStored, "Expirée"],
      ];
      for (const [entry, word] of closed) {
        const { response, html } = await page(
          `/envois/${entry.messageId}`,
          alice.cookie,
        );
        const text = visible(html);
        expect(response.status, entry.state).toBe(200);
        expect(text.includes(word), entry.state).toBe(true);
        expect(text.includes("Effacé"), entry.state).toBe(true);
        expect(text.includes(RETAINED), entry.state).toBe(false);
        expect(text.includes("Rappeler ce message")).toBe(false);
        expect(html.includes("/rappeler")).toBe(false);
      }
    });

    it("renders the expired page, identical to the stored one, the second the time runs out", async () => {
      const entry = await seed(alice, "pending", {
        expiresAt: Date.now() + 120_000,
      });
      const open = visible(
        (await page(`/envois/${entry.messageId}`, alice.cookie)).html,
      );
      expect(open.includes(RETAINED)).toBe(true);
      expect(open.includes("En attente")).toBe(true);
      setClock(entry.expiresAt - 1);
      expect(
        visible(
          (await page(`/envois/${entry.messageId}`, alice.cookie)).html,
        ).includes(RETAINED),
      ).toBe(true);
      setClock(entry.expiresAt);
      const { html } = await page(`/envois/${entry.messageId}`, alice.cookie);
      const text = visible(html);
      expect(text.includes("Expirée")).toBe(true);
      expect(text.includes("Effacé")).toBe(true);
      expect(text.includes(RETAINED)).toBe(false);
      expect(text.includes("En attente")).toBe(false);
      expect(html.includes("/rappeler")).toBe(false);
      const list = await page("/envois", alice.cookie);
      const row = rowText(list.html, `/envois/${entry.messageId}`);
      expect(row?.includes("Expirée")).toBe(true);
    });

    it("answers the uniform 404 to a stranger, for the invitation and for an unknown id alike", async () => {
      const foreign = await page(
        `/envois/${pending.messageId}`,
        stranger.cookie,
      );
      const unknown = await page(
        "/envois/msg_AAAAAAAAAAAAAAAAAAAAAA",
        stranger.cookie,
      );
      expect(foreign.response.status).toBe(404);
      expect(unknown.response.status).toBe(404);
      // The only difference is the id the « Changer de compte » button carries back to.
      const same = (html: string) =>
        html.replace(/msg_[A-Za-z0-9_-]{22}/g, "{ID}");
      expect(same(foreign.html) === same(unknown.html)).toBe(true);
      expect(foreign.html.includes(pending.hint)).toBe(false);
    });

    it("never offers the recall of an invitation: the recall page and the recall POST change nothing", async () => {
      const before = await tableSnapshot(tables);
      const get = await page(
        `/envois/${pending.messageId}/rappeler`,
        alice.cookie,
      );
      expect(get.response.status).toBe(303);
      expect(get.response.headers.get("Location")).toBe(
        `/envois/${pending.messageId}`,
      );
      const posted = await post(
        `/envois/${pending.messageId}/rappeler`,
        {},
        { cookie: alice.cookie },
      );
      expect(posted.status).toBe(303);
      expect(posted.headers.get("Location")).toBe(
        `/envois/${pending.messageId}`,
      );
      expect((await tableSnapshot(tables)) === before).toBe(true);
      expect((await invitationRow(pending.id))?.state).toBe("pending");
    });
  });

  describe("list_sent", () => {
    it("prints one line per unreleased invitation with the exact phrase of its state", async () => {
      const text = await sentText(alice.id);
      const lines = text.split("\n");
      const rankOf = (entry: Seeded) =>
        lines.findIndex((line) => line.includes(entry.messageId));
      const expected: Array<[Seeded, string]> = [
        [
          pending,
          `invitation en attente de la personne invitée, lien valable jusqu'au ${iso(pending.expiresAt)}`,
        ],
        [
          inert,
          `invitation en attente de la personne invitée, lien valable jusqu'au ${iso(inert.expiresAt)}`,
        ],
        [
          claimed,
          `invitation acceptée le ${iso(claimed.claimedAt ?? 0)}, en attente de la confirmation du contact par l'utilisateur dans la rubrique Contacts du site, valable jusqu'au ${iso(claimed.expiresAt)}`,
        ],
        [
          silenced,
          `invitation en attente de la personne invitée, lien valable jusqu'au ${iso(silenced.expiresAt)}`,
        ],
        [declined, `invitation refusée le ${iso(declined.resolvedAt ?? 0)}`],
        [reported, `invitation refusée le ${iso(reported.resolvedAt ?? 0)}`],
        [
          senderDeclined,
          `invitation non confirmée par l'utilisateur le ${iso(senderDeclined.resolvedAt ?? 0)}`,
        ],
        [
          revoked,
          `invitation retirée par l'utilisateur le ${iso(revoked.resolvedAt ?? 0)}`,
        ],
        [
          expiredStored,
          `invitation expirée le ${iso(expiredStored.expiresAt)}`,
        ],
        [overdue, `invitation expirée le ${iso(overdue.expiresAt)}`],
      ];
      for (const [entry, phrase] of expected) {
        expect(lineOf(text, entry.messageId), entry.state).toBe(
          invitationLine(rankOf(entry), entry, phrase),
        );
      }
      // The header counts every message of the user and every unreleased invitation.
      expect(lines[0]).toBe(
        `Messages envoyés : ${
          (await countRows("message", "sender_id = ?1", [alice.id])) +
          (await countRows(
            "brief_invitation",
            "sender_id = ?1 AND state <> 'confirmed'",
            [alice.id],
          ))
        }.`,
      );
    });

    it("lists the released brief as a normal phase-5 line", async () => {
      const text = await sentText(alice.id);
      const line = lineOf(text, released.messageId);
      expect(line.includes(`À : ${released.address} (adresse vérifiée).`)).toBe(
        true,
      );
      expect(line.includes("adresse invitée")).toBe(false);
      expect(line.includes("État : accepté par le destinataire le ")).toBe(
        true,
      );
    });

    it("carries no link, no code, no address and no token for an invitation, and passes the server-text gate", async () => {
      const text = await sentText(alice.id);
      expect(text.includes(BYTES_CANARY)).toBe(false);
      expect(/\/i\/[0-9a-f]{40}/.test(text)).toBe(false);
      expect(
        /[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}/.test(
          text,
        ),
      ).toBe(false);
      expect(text.match(/https?:\/\/\S+/g) ?? []).toEqual([`${BASE}/envois.`]);
      for (const entry of [pending, claimed, silenced, declined, revoked]) {
        expect(text.includes(entry.address)).toBe(false);
      }
      for (const line of text.split("\n")) {
        assertServerAuthoredText(line, { base: BASE, invitation: true });
      }
    });

    it("renders a report and a refusal alike, and an expired row alike before and after the hourly run", async () => {
      const text = await sentText(alice.id);
      const strip = (entry: Seeded) =>
        lineOf(text, entry.messageId)
          .replace(entry.messageId, "{ID}")
          .replace(entry.hint, "{HINT}")
          .replace(/^\d+\. /, "")
          .replaceAll(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z/g, "{ISO}");
      expect(strip(reported)).toBe(strip(declined));
      const before = lineOf(text, overdue.messageId);
      await env.DB.prepare(
        `UPDATE brief_invitation
            SET state = 'expired', resolved_at = ?2, ciphertext = NULL, wrap = NULL,
                wrap_ref = NULL, erased_at = ?2
          WHERE id = ?1`,
      )
        .bind(overdue.id, Date.now())
        .run();
      const after = lineOf(await sentText(alice.id), overdue.messageId);
      expect(after).toBe(before);
    });

    it("writes nothing", async () => {
      const before = await tableSnapshot(tables);
      await sentText(alice.id);
      expect((await tableSnapshot(tables)) === before).toBe(true);
    });

    it("lists nothing of another sender", async () => {
      const text = await sentText(stranger.id);
      expect(text).toBe("Aucun message envoyé.");
    });
  });

  describe("the cap of fifty rows counts both kinds", () => {
    it("shows the fifty most recent, messages and invitations together, and says there are more", async () => {
      const { a, b } = await readerPair("invsent-cap");
      await ageAccount(a.id);
      const t0 = Date.now() - 10 * DAY;
      for (let index = 0; index < 28; index += 1) {
        await seedAcceptedMessage(a.id, b.id, {
          title: `Cap ${index}`,
          body: `Corps ${index}`,
          state: "delivered",
          createdAt: t0 + index * 2000,
        });
      }
      const invites: Seeded[] = [];
      for (let index = 0; index < 27; index += 1) {
        const entry = await seed(a, "pending");
        await env.DB.prepare(
          "UPDATE brief_invitation SET created_at = ?2 WHERE id = ?1",
        )
          .bind(entry.id, t0 + index * 2000 + 1000)
          .run();
        invites.push(entry);
      }
      const { html } = await page("/envois", a.cookie);
      expect(rowHrefs(html)).toHaveLength(50);
      expect(visible(html)).toContain(
        "Les 50 messages les plus récents sont affichés.",
      );
      const text = await sentText(a.id);
      expect(text.split("\n")[0]).toBe("Messages envoyés : 55.");
      expect(
        text.split("\n").filter((line) => /^\d+\. Identifiant/.test(line)),
      ).toHaveLength(50);
      expect(text).toContain("Les 50 messages les plus récents sont affichés.");
      // The oldest rows are the ones left out: the first message and the first invitation.
      expect(html.includes(invites[0]?.messageId ?? "none")).toBe(false);
    });
  });
});
