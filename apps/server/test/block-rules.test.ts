// The silent rules of a block (plan 05-06, CONT-02, UI-SPEC D44, P29, decisions P4 and P5): a
// blocked person's invitations cannot be accepted by the blocker and write nothing, their claims
// of the blocker's links are stored silenced (never shown, never e-mailed, never confirmable, and
// rendered as an unanswered link), and every unconfirmed claim stops being shown or confirmable at
// the invitation's expires_at. Contacts are built through the real flow; the clock is faked only
// for Date, like the phase-3 suites.
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getInvitationForViewer,
  hashToken,
  INVITATION_OPEN_MAX,
} from "../src/core/contacts.ts";
import { testOutbox } from "../src/email/sender.ts";
import { type Person, person } from "./helpers/phase3-journey.ts";
import { tableSnapshot } from "./helpers/phase4.ts";
import {
  becomeContacts,
  claim,
  confirmOnWeb,
  contactIdOf,
  endContactOnWeb,
  fetchPage,
  invitationFor,
  invitationRow,
  normaliseForCompare,
  notificationCount,
  sectionRows,
} from "./helpers/phase5.ts";
import { decode, h1Of, page, post } from "./helpers/signin.ts";

const DAY_MS = 86_400_000;

afterEach(() => {
  vi.useRealTimers();
});

function plain(html: string): string {
  return decode(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

// V blocks O: the two are contacts through the real flow first, then V posts the block.
async function blockedPair(prefix: string): Promise<{ v: Person; o: Person }> {
  const v = await person(`${prefix}-v`, "Viva Bloqueuse");
  const o = await person(`${prefix}-o`, "Oscar Bloque");
  await becomeContacts(v, o);
  const blocked = await endContactOnWeb(
    v,
    await contactIdOf(v.id, o.id),
    "bloquer",
  );
  expect(blocked.status).toBe(303);
  return { v, o };
}

function randomToken(): string {
  return btoa(
    String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))),
  )
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function randomId22(): string {
  return randomToken().slice(0, 22);
}

// Open links written straight into the table, old enough not to meet the per-minute rate.
async function seedOpenLinks(inviterId: string, count: number): Promise<void> {
  const now = Date.now();
  await env.DB.batch(
    Array.from({ length: count }, (_, index) =>
      env.DB.prepare(
        `INSERT INTO contact_invitation (id, inviter_id, token_hash, state, created_at, expires_at)
         VALUES (?1, ?2, ?3, 'open', ?4, ?5)`,
      ).bind(
        `inv_${randomId22()}`,
        inviterId,
        [...crypto.getRandomValues(new Uint8Array(32))]
          .map((byte) => byte.toString(16).padStart(2, "0"))
          .join(""),
        now - 2 * DAY_MS - index,
        now + 5 * DAY_MS,
      ),
    ),
  );
}

describe("a link of a blocked person, opened by the blocker", () => {
  it("shows « Vous avez bloqué cette personne », with no accept button, and writes nothing", async () => {
    const v = await person("br-link-v", "Viva Bloqueuse");
    const o = await person("br-link-o", "Oscar Bloque");
    await becomeContacts(v, o);
    // O's link exists before the block: it is not closed by the block (D44).
    const link = await invitationFor(o);
    expect(
      (await endContactOnWeb(v, await contactIdOf(v.id, o.id), "bloquer"))
        .status,
    ).toBe(303);

    const oBefore = sectionRows(
      (await fetchPage("/contacts", o)).html,
      "Invitations en attente",
    );
    expect(oBefore).toHaveLength(1);
    const snapshotTables = ["contact_invitation", "notification", "contact"];
    const snapshot = await tableSnapshot(snapshotTables);

    const landing = await fetchPage(link.path, v);
    expect(landing.status).toBe(200);
    expect(h1Of(landing.html)).toBe("Vous avez bloqué cette personne");
    expect(plain(landing.html)).toContain(
      `${o.email} fait partie de vos contacts bloqués, donc vous ne pouvez pas accepter son invitation. Pour l'accepter, débloquez d'abord cette personne depuis « Contacts », puis rouvrez ce lien.`,
    );
    expect(landing.html).toMatch(
      /<a [^>]*href="\/contacts"[^>]*>Voir mes contacts<\/a>/,
    );
    expect(landing.html).not.toContain("/accepter");
    expect(landing.html).not.toContain("/refuser");
    expect(landing.html).not.toContain("Accepter l'invitation");
    // GET never writes.
    expect(await tableSnapshot(snapshotTables)).toBe(snapshot);

    for (const action of ["accepter", "refuser"] as const) {
      const answered = await post(
        `${link.path}/${action}`,
        {},
        { cookie: v.cookie },
      );
      expect(answered.status).toBe(200);
      expect(h1Of(await answered.text())).toBe(
        "Vous avez bloqué cette personne",
      );
    }
    // Nothing was written: the link is still open, unclaimed, and nobody was told.
    expect(await tableSnapshot(snapshotTables)).toBe(snapshot);
    expect(await invitationRow(link.id)).toMatchObject({
      state: "open",
      invitee_id: null,
      silenced_at: null,
    });
    expect(await notificationCount(link.id)).toBe(0);
    // O still sees the link as an unanswered one, byte for byte.
    const oAfter = sectionRows(
      (await fetchPage("/contacts", o)).html,
      "Invitations en attente",
    );
    expect(oAfter).toEqual(oBefore);
    expect(oAfter[0]).toContain("Pas encore utilisé");
  });

  it("reads the kind blocked_by_viewer with the inviter's e-mail, after the invalid checks", async () => {
    const { v, o } = await blockedPair("br-kind");
    const link = await invitationFor(o);
    const token = link.path.slice("/invitations/".length);
    expect(
      await getInvitationForViewer(env.DB, token, v.id, Date.now()),
    ).toEqual({ kind: "blocked_by_viewer", inviterEmail: o.email });
    // The inviter's own view and a stranger's are unchanged.
    expect(
      (await getInvitationForViewer(env.DB, token, o.id, Date.now())).kind,
    ).toBe("own");
    const stranger = await person("br-kind-s", "Sam Etranger");
    expect(
      (await getInvitationForViewer(env.DB, token, stranger.id, Date.now()))
        .kind,
    ).toBe("open");
    // Expired: the invalid answer wins over the blocked one.
    expect(
      (
        await getInvitationForViewer(
          env.DB,
          token,
          v.id,
          Date.now() + 8 * DAY_MS,
        )
      ).kind,
    ).toBe("invalid");
  });

  it("keeps the phase-3 invalid page for an expired, a closed and an unknown link", async () => {
    const { v, o } = await blockedPair("br-inv");
    const expired = await invitationFor(o);
    const declined = await invitationFor(o);
    await env.DB.prepare(
      "UPDATE contact_invitation SET expires_at = ?2 WHERE id = ?1",
    )
      .bind(expired.id, Date.now() - 1000)
      .run();
    await env.DB.prepare(
      "UPDATE contact_invitation SET state = 'declined', invitee_id = ?2 WHERE id = ?1",
    )
      .bind(declined.id, (await person("br-inv-d", "Dora Refus")).id)
      .run();
    const paths = [
      expired.path,
      declined.path,
      `/invitations/${randomToken()}`,
      "/invitations/pas-un-jeton",
    ];
    const bodies = new Set<string>();
    for (const path of paths) {
      const answered = await fetchPage(path, v);
      expect(answered.status).toBe(404);
      expect(h1Of(answered.html)).toBe("Cette invitation n'est plus valable");
      bodies.add(normaliseForCompare(answered.html));
      // A POST on a link that is not live changes nothing and lands on /contacts (phase 3), never
      // on the blocked page; a malformed token is the invalid page.
      const posted = await post(`${path}/accepter`, {}, { cookie: v.cookie });
      if (path === "/invitations/pas-un-jeton") {
        expect(posted.status).toBe(404);
      } else {
        expect(posted.status).toBe(303);
        expect(posted.headers.get("Location")).toBe("/contacts");
      }
    }
    expect(bodies.size).toBe(1);
  });
});

describe("a claim of the blocker's link by the blocked person", () => {
  it("is stored silenced, shown to nobody, e-mailed to nobody, and looks unanswered to the blocker", async () => {
    const { v, o } = await blockedPair("br-claim");
    const l2 = await invitationFor(v);
    // The control: a link of V that nobody opened.
    const l3 = await invitationFor(v);
    const outbox = testOutbox().length;

    // O sees the normal landing and the normal accepted flow.
    const landing = await fetchPage(l2.path, o);
    expect(landing.status).toBe(200);
    expect(h1Of(landing.html)).toBe("Invitation à devenir contact");
    const accepted = await claim(o, l2.path);
    expect(accepted.status).toBe(303);
    expect(accepted.headers.get("Location")).toBe(
      "/contacts?msg=invitation-acceptee",
    );
    const row = await invitationRow(l2.id);
    expect(row).toMatchObject({ state: "claimed", invitee_id: o.id });
    expect(row?.silenced_at).not.toBeNull();
    expect(row?.silenced_at).toBe(row?.claimed_at);
    expect(await notificationCount(l2.id)).toBe(0);
    expect(testOutbox().length).toBe(outbox);

    // O's own view: the row of any claim waiting for confirmation.
    const oContacts = await fetchPage("/contacts?msg=invitation-acceptee", o);
    const accepting = sectionRows(oContacts.html, "Invitations acceptées");
    expect(accepting).toHaveLength(1);
    expect(accepting[0]).toContain("En attente de confirmation");

    // V's /contacts: no request, and the claimed link renders like the unused one.
    const vContacts = await fetchPage("/contacts", v);
    expect(vContacts.text).not.toContain("Demandes à confirmer");
    const pending = sectionRows(vContacts.html, "Invitations en attente");
    expect(pending).toHaveLength(2);
    expect(pending[0]).toBe(pending[1]);
    expect(pending[0]).toContain("Pas encore utilisé");
    expect((await invitationRow(l3.id))?.state).toBe("open");
    expect(pending.join("")).not.toContain(o.email);
    expect(vContacts.text).not.toContain(l2.id);

    // V cannot open the request, nor confirm or refuse it.
    const unknown = await fetchPage(
      `/contacts/demandes/inv_${randomId22()}`,
      v,
    );
    const request = await fetchPage(`/contacts/demandes/${l2.id}`, v);
    expect(request.status).toBe(404);
    expect(normaliseForCompare(request.html)).toBe(
      normaliseForCompare(unknown.html),
    );
    const tables = ["contact_invitation", "contact", "notification"];
    const snapshot = await tableSnapshot(tables);
    for (const action of ["confirmer", "refuser"] as const) {
      const posted = await post(
        `/contacts/demandes/${l2.id}/${action}`,
        {},
        { cookie: v.cookie },
      );
      expect(posted.status).toBe(303);
      expect(posted.headers.get("Location")).toBe("/contacts");
    }
    expect(await tableSnapshot(tables)).toBe(snapshot);
    expect(testOutbox().length).toBe(outbox);
  });

  it("renders for the blocked person exactly like a normal claim, a control pair serving as the model", async () => {
    const { v, o } = await blockedPair("br-ctl-b");
    const cv = await person("br-ctl-v", "Clara Controle");
    const co = await person("br-ctl-o", "Camille Controle");
    const silenced = await invitationFor(v);
    const normal = await invitationFor(cv);
    expect((await claim(o, silenced.path)).status).toBe(303);
    expect((await claim(co, normal.path)).status).toBe(303);
    expect((await invitationRow(silenced.id))?.silenced_at).not.toBeNull();
    expect((await invitationRow(normal.id))?.silenced_at).toBeNull();

    const view = (html: string, inviter: Person) =>
      normaliseForCompare(
        sectionRows(html, "Invitations acceptées").join("\n"),
        { [inviter.email]: "{inviter}" },
      );
    expect(view((await fetchPage("/contacts", o)).html, v)).toBe(
      view((await fetchPage("/contacts", co)).html, cv),
    );
    // The landing of the claimed link, opened again by the invitee, is the same page too.
    const again = (html: string) => normaliseForCompare(html);
    expect(again((await fetchPage(silenced.path, o)).html)).toBe(
      again((await fetchPage(normal.path, co)).html),
    );
    // The control claim, unlike the silenced one, is a request the inviter sees and was told about.
    const request = sectionRows(
      (await fetchPage("/contacts", cv)).html,
      "Demandes à confirmer",
    );
    expect(request).toHaveLength(1);
    expect(await notificationCount(normal.id)).toBe(1);
    expect(await notificationCount(silenced.id)).toBe(0);
  });

  it("counts toward the open-link cap like an unanswered link", async () => {
    const { v, o } = await blockedPair("br-cap");
    const silenced = await invitationFor(v);
    expect((await claim(o, silenced.path)).status).toBe(303);
    await seedOpenLinks(v.id, INVITATION_OPEN_MAX - 2);
    // Nine rows: the eight open ones and the silenced claim. One more is allowed ...
    const ninth = await post("/contacts/invitations", {}, { cookie: v.cookie });
    expect(ninth.status).toBe(303);
    // ... and the tenth is refused with the cap sentence.
    const tenth = await post("/contacts/invitations", {}, { cookie: v.cookie });
    expect(tenth.status).toBe(409);
    expect(plain(await tenth.text())).toContain(
      `Vous avez déjà ${INVITATION_OPEN_MAX} invitations en attente.`,
    );
  });
});

describe("the expiry of an unconfirmed claim", () => {
  it("hides a silenced claim from both sides once the invitation has expired", async () => {
    const { v, o } = await blockedPair("br-exp-s");
    const l2 = await invitationFor(v);
    expect((await claim(o, l2.path)).status).toBe(303);
    const { expires_at: expiresAt } = (await invitationRow(l2.id)) as {
      expires_at: number;
    };
    expect(
      sectionRows(
        (await fetchPage("/contacts", o)).html,
        "Invitations acceptées",
      ),
    ).toHaveLength(1);
    expect(
      sectionRows(
        (await fetchPage("/contacts", v)).html,
        "Invitations en attente",
      ),
    ).toHaveLength(1);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(expiresAt + 1000);
    const oLater = await fetchPage("/contacts", o);
    const vLater = await fetchPage("/contacts", v);
    expect(oLater.text).not.toContain("Invitations acceptées");
    expect(vLater.text).not.toContain("Invitations en attente");
    expect(vLater.text).not.toContain("Demandes à confirmer");
  });

  it("hides a normal claim after expires_at: no request, no accepted row, a 404 page and a confirmation that changes nothing", async () => {
    const a = await person("br-exp-a", "Alice Expire");
    const b = await person("br-exp-b", "Bob Expire");
    const link = await invitationFor(a);
    expect((await claim(b, link.path)).status).toBe(303);
    const { expires_at: expiresAt } = (await invitationRow(link.id)) as {
      expires_at: number;
    };
    // Before the expiry: the request is shown and open.
    expect(
      sectionRows(
        (await fetchPage("/contacts", a)).html,
        "Demandes à confirmer",
      ),
    ).toHaveLength(1);
    expect((await fetchPage(`/contacts/demandes/${link.id}`, a)).status).toBe(
      200,
    );

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(expiresAt + 1000);
    expect((await fetchPage("/contacts", a)).text).not.toContain(
      "Demandes à confirmer",
    );
    expect((await fetchPage("/contacts", b)).text).not.toContain(
      "Invitations acceptées",
    );
    expect((await fetchPage(`/contacts/demandes/${link.id}`, a)).status).toBe(
      404,
    );
    const tables = ["contact_invitation", "contact", "notification"];
    const snapshot = await tableSnapshot(tables);
    for (const action of ["confirmer", "refuser"] as const) {
      const posted = await post(
        `/contacts/demandes/${link.id}/${action}`,
        {},
        { cookie: a.cookie },
      );
      expect(posted.headers.get("Location")).toBe("/contacts");
    }
    expect(await tableSnapshot(tables)).toBe(snapshot);
    // The claimed link is no longer a link the invitee can reopen as « already accepted ».
    const reopened = await fetchPage(link.path, b);
    expect(h1Of(reopened.html)).toBe("Cette invitation n'est plus valable");
  });

  it("keeps the phase-3 behaviour of a normal claim: the request is e-mailed and can be confirmed before expires_at", async () => {
    const a = await person("br-ok-a", "Alice Normale");
    const b = await person("br-ok-b", "Bob Normal");
    const link = await invitationFor(a);
    expect((await claim(b, link.path)).status).toBe(303);
    expect((await invitationRow(link.id))?.silenced_at).toBeNull();
    expect(await notificationCount(link.id)).toBe(1);
    const confirmed = await confirmOnWeb(a, link.id);
    expect(confirmed.headers.get("Location")).toBe(
      "/contacts?msg=contact-confirme",
    );
    expect(await invitationRow(link.id)).toMatchObject({ state: "confirmed" });
  });
});

describe("the hash of a link", () => {
  it("is the only thing stored: a claimed silenced link keeps no token", async () => {
    const { v, o } = await blockedPair("br-hash");
    const link = await invitationFor(v);
    expect((await claim(o, link.path)).status).toBe(303);
    const token = link.path.slice("/invitations/".length);
    const rows = await env.DB.prepare(
      "SELECT token_hash FROM contact_invitation WHERE id = ?1",
    )
      .bind(link.id)
      .first<{ token_hash: string }>();
    expect(rows?.token_hash).toBe(await hashToken(token));
    expect((await page("/contacts", v.cookie)).html).not.toContain(token);
  });
});
