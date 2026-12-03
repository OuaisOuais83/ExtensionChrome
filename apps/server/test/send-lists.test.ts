// Send lists (plan 10-08, BRIEF-02 first half; decisions F4, F5, G13, G14, G17 of phase 10; UI-SPEC D160).
// « core »: the management functions and the member resolution, owner in every statement. « pages »:
// the web pages of a list, owner only, same-origin POSTs, confirmed contacts only, and the list name
// nowhere but on its owner's pages. A list is the owner's own label: never a log line, a mail or
// another person's page.
import { env } from "cloudflare:workers";
import { LIMITS } from "../src/core/policy/limits.ts";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { endContact } from "../src/core/contacts.ts";
import {
  createList,
  deleteList,
  eligibleMembers,
  getListForOwner,
  listLists,
  membersDigest,
  renameList,
  resolveListByName,
  setMembers,
} from "../src/core/send-list.ts";
import { captureConsole } from "./helpers/oauth-flow.ts";
import { insertContactPair } from "./helpers/phase3.ts";
import { type Person, person } from "./helpers/phase3-journey.ts";
import { listOf } from "./helpers/phase10.ts";

const NAME = "équipe marketing";

async function membersOf(listId: string): Promise<string[]> {
  const rows = await env.DB.prepare(
    "SELECT contact_id FROM send_list_member WHERE list_id = ?1 ORDER BY contact_id",
  )
    .bind(listId)
    .all<{ contact_id: string }>();
  return rows.results.map((row) => row.contact_id);
}

async function pairWith(owner: Person, name: string) {
  const other = await person("p10-sl", name);
  const ids = await insertContactPair(owner.id, other.id);
  return { person: other, ct: ids.aToB, oCt: ids.bToA };
}

describe("core", () => {
  let lea: Person;
  let paul: Person;

  beforeAll(async () => {
    lea = await person("p10-sl-lea", "Léa Liste");
    paul = await person("p10-sl-paul", "Paul Membre");
  });

  afterEach(() => {
    captureConsole().restore();
  });

  describe("createList and renameList", () => {
    it("creates a list with an ls_ id, stores the name as written and its comparison key", async () => {
      const owner = await person("p10-sl-c", "Créatrice");
      const created = await createList(env.DB, owner.id, `  ${NAME} `, 1000);
      expect(created.ok).toBe(true);
      if (!created.ok) {
        return;
      }
      expect(created.id).toMatch(/^ls_[A-Za-z0-9_-]{22}$/);
      const row = await env.DB.prepare(
        "SELECT owner_id, name, name_key, created_at, updated_at FROM send_list WHERE id = ?1",
      )
        .bind(created.id)
        .first<Record<string, unknown>>();
      expect(row).toEqual({
        owner_id: owner.id,
        name: NAME,
        name_key: NAME,
        created_at: 1000,
        updated_at: 1000,
      });
    });

    it("refuses a twin name (case and spaces) for the same owner, but not for another owner", async () => {
      const owner = await person("p10-sl-t1", "Une");
      const other = await person("p10-sl-t2", "Autre");
      expect((await createList(env.DB, owner.id, NAME, 1)).ok).toBe(true);
      expect(
        await createList(env.DB, owner.id, "  Équipe   MARKETING ", 2),
      ).toEqual({
        ok: false,
        reason: "name_taken",
      });
      expect((await createList(env.DB, other.id, NAME, 3)).ok).toBe(true);
    });

    it("refuses an invalid name with the name rule, writes nothing, and says it with a closed log outcome", async () => {
      const owner = await person("p10-sl-n", "Nom");
      const capture = captureConsole();
      for (const bad of ["", "   ", "a\nb", "x".repeat(61), "a\u0007b"]) {
        const result = await createList(env.DB, owner.id, bad, 1);
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.reason).toBe("name");
        }
      }
      const count = await env.DB.prepare(
        "SELECT count(*) AS n FROM send_list WHERE owner_id = ?1",
      )
        .bind(owner.id)
        .first<{ n: number }>();
      expect(count?.n).toBe(0);
      expect(capture.text()).toContain('"listOutcome":"refused_name"');
    });

    it("refuses the 21st list and keeps the first twenty", async () => {
      const owner = await person("p10-sl-cap", "Plafond");
      for (let index = 0; index < LIMITS.listsPerUser; index += 1) {
        expect(
          (await createList(env.DB, owner.id, `liste ${index}`, index)).ok,
        ).toBe(true);
      }
      expect(await createList(env.DB, owner.id, "une de trop", 99)).toEqual({
        ok: false,
        reason: "cap",
      });
      expect((await listLists(env.DB, owner.id)).length).toBe(
        LIMITS.listsPerUser,
      );
    });

    it("renames a list and keeps its members; refuses a twin of another list, an invalid name and another owner's list", async () => {
      const owner = await person("p10-sl-r", "Renomme");
      const a = await pairWith(owner, "Membre Un");
      const first = await listOf(owner, [a.person], "première");
      const second = await createList(env.DB, owner.id, "seconde", 5);
      expect(second.ok).toBe(true);
      expect(
        await renameList(env.DB, owner.id, first.id, "Première Équipe", 10),
      ).toEqual({
        ok: true,
      });
      const view = await getListForOwner(env.DB, owner.id, first.id);
      expect(view?.name).toBe("Première Équipe");
      expect(view?.members.map((member) => member.contactId)).toEqual([a.ct]);
      expect(
        await renameList(env.DB, owner.id, first.id, "SECONDE", 11),
      ).toEqual({
        ok: false,
        reason: "name_taken",
      });
      const invalid = await renameList(env.DB, owner.id, first.id, "a\nb", 12);
      expect(invalid.ok).toBe(false);
      // A rename to the same key (only the case changes) is the list itself, not a twin.
      expect(
        await renameList(env.DB, owner.id, first.id, "première équipe", 13),
      ).toEqual({
        ok: true,
      });
      const stranger = await person("p10-sl-r2", "Etranger");
      expect(
        await renameList(env.DB, stranger.id, first.id, "volée", 14),
      ).toEqual({
        ok: false,
        reason: "not_found",
      });
      expect((await getListForOwner(env.DB, owner.id, first.id))?.name).toBe(
        "première équipe",
      );
    });
  });

  describe("setMembers", () => {
    it("sets three active contacts as three rows, and replaces the set in one batch", async () => {
      const owner = await person("p10-sl-s", "Membres");
      const [a, b, c] = [
        await pairWith(owner, "Alice Trois"),
        await pairWith(owner, "Bruno Trois"),
        await pairWith(owner, "Carla Trois"),
      ];
      const list = await createList(env.DB, owner.id, NAME, 1);
      if (!list.ok) {
        throw new Error("list");
      }
      expect(
        await setMembers(env.DB, owner.id, list.id, [a.ct, b.ct, c.ct], 2),
      ).toEqual({
        ok: true,
      });
      expect(await membersOf(list.id)).toEqual([a.ct, b.ct, c.ct].sort());
      // A member kept keeps its added_at; the one left out goes; a duplicate id counts once.
      expect(
        await setMembers(env.DB, owner.id, list.id, [b.ct, b.ct], 9),
      ).toEqual({ ok: true });
      expect(await membersOf(list.id)).toEqual([b.ct]);
      const kept = await env.DB.prepare(
        "SELECT added_at FROM send_list_member WHERE list_id = ?1 AND contact_id = ?2",
      )
        .bind(list.id, b.ct)
        .first<{ added_at: number }>();
      expect(kept?.added_at).toBe(2);
      expect(await setMembers(env.DB, owner.id, list.id, [], 10)).toEqual({
        ok: true,
      });
      expect(await membersOf(list.id)).toEqual([]);
    });

    it("refuses the whole change when one id is another user's contact, a removed contact, or not a contact id", async () => {
      const owner = await person("p10-sl-f", "Refus");
      const a = await pairWith(owner, "Alice Refus");
      const gone = await pairWith(owner, "Bruno Parti");
      const stranger = await person("p10-sl-f2", "Voisin");
      const foreign = await pairWith(stranger, "Contact Voisin");
      await endContact(env.DB, owner.id, gone.ct, "removed", 50);
      const list = await createList(env.DB, owner.id, NAME, 1);
      if (!list.ok) {
        throw new Error("list");
      }
      expect((await setMembers(env.DB, owner.id, list.id, [a.ct], 2)).ok).toBe(
        true,
      );
      const capture = captureConsole();
      for (const bad of [
        foreign.ct,
        gone.ct,
        "ct_AAAAAAAAAAAAAAAAAAAAAA",
        "pas un id",
      ]) {
        expect(
          await setMembers(env.DB, owner.id, list.id, [a.ct, bad], 3),
        ).toEqual({
          ok: false,
          reason: "member",
        });
      }
      // Nothing changed.
      expect(await membersOf(list.id)).toEqual([a.ct]);
      expect(capture.text()).toContain('"listOutcome":"refused_member"');
    });

    it("refuses 11 members, accepts 10, and refuses a list that is not the owner's", async () => {
      const owner = await person("p10-sl-m", "Dix");
      const contacts: string[] = [];
      for (let index = 0; index < LIMITS.listMembers + 1; index += 1) {
        contacts.push((await pairWith(owner, `Membre ${index} Dix`)).ct);
      }
      const list = await createList(env.DB, owner.id, NAME, 1);
      if (!list.ok) {
        throw new Error("list");
      }
      expect(await setMembers(env.DB, owner.id, list.id, contacts, 2)).toEqual({
        ok: false,
        reason: "cap",
      });
      expect(await membersOf(list.id)).toEqual([]);
      expect(
        (
          await setMembers(
            env.DB,
            owner.id,
            list.id,
            contacts.slice(0, LIMITS.listMembers),
            3,
          )
        ).ok,
      ).toBe(true);
      const stranger = await person("p10-sl-m2", "Intrus");
      expect(await setMembers(env.DB, stranger.id, list.id, [], 4)).toEqual({
        ok: false,
        reason: "not_found",
      });
      expect((await membersOf(list.id)).length).toBe(LIMITS.listMembers);
    });
  });

  describe("deleteList", () => {
    it("removes the list and its members, and closes the owner's open held requests of that list (refused, payload purged)", async () => {
      const owner = await person("p10-sl-d", "Supprime");
      const a = await pairWith(owner, "Alice Supprime");
      const list = await listOf(owner, [a.person]);
      const other = await listOf(owner, [a.person], "autre liste");
      const seed = (id: string, listId: string, status = "pending") =>
        env.DB.prepare(
          `INSERT INTO pending_send
             (id, user_id, list_id, content_sha256, size_chars, ciphertext, wrap_ref, wrap,
              created_at, expires_at, status, canon_v)
           VALUES (?1, ?2, ?3, ?4, 10, x'0102', 'wr', x'0304', 1000, ?5, ?6, 1)`,
        ).bind(
          id,
          owner.id,
          listId,
          "a".repeat(64),
          Date.now() + 600_000,
          status,
        );
      await env.DB.batch([
        seed("1".repeat(32), list.id),
        seed("2".repeat(32), other.id),
      ]);
      expect(await deleteList(env.DB, owner.id, list.id, 2000)).toEqual({
        ok: true,
      });
      expect(await getListForOwner(env.DB, owner.id, list.id)).toBeNull();
      expect(await membersOf(list.id)).toEqual([]);
      const closed = await env.DB.prepare(
        "SELECT status, decided_at, ciphertext, wrap, wrap_ref FROM pending_send WHERE id = ?1",
      )
        .bind("1".repeat(32))
        .first<Record<string, unknown>>();
      expect(closed).toEqual({
        status: "refused",
        decided_at: 2000,
        ciphertext: null,
        wrap: null,
        wrap_ref: null,
      });
      // The request of the owner's other list is untouched.
      const open = await env.DB.prepare(
        "SELECT status, ciphertext FROM pending_send WHERE id = ?1",
      )
        .bind("2".repeat(32))
        .first<{ status: string; ciphertext: unknown }>();
      expect(open?.status).toBe("pending");
      expect(open?.ciphertext).not.toBeNull();
      // The other list and its member row survive.
      expect((await membersOf(other.id)).length).toBe(1);
    });

    it("does nothing for another owner's list or an unknown id", async () => {
      const owner = await person("p10-sl-d2", "Proprio");
      const stranger = await person("p10-sl-d3", "Voleur");
      const a = await pairWith(owner, "Alice Proprio");
      const list = await listOf(owner, [a.person]);
      expect(await deleteList(env.DB, stranger.id, list.id, 1)).toEqual({
        ok: false,
        reason: "not_found",
      });
      expect(
        await deleteList(env.DB, owner.id, "ls_AAAAAAAAAAAAAAAAAAAAAA", 1),
      ).toEqual({
        ok: false,
        reason: "not_found",
      });
      expect(
        (await getListForOwner(env.DB, owner.id, list.id))?.members.length,
      ).toBe(1);
    });
  });

  describe("eligibleMembers and membersDigest", () => {
    it("lists the members whose two directed rows are active, in the order of their e-mails, and follows every end of a contact", async () => {
      const owner = await person("p10-sl-e", "Eligible");
      const carla = await pairWith(owner, "Carla Eligible");
      const alice = await pairWith(owner, "Alice Eligible");
      const bruno = await pairWith(owner, "Bruno Eligible");
      const list = await listOf(owner, [
        carla.person,
        alice.person,
        bruno.person,
      ]);
      const emails = (members: readonly { email: string }[]) =>
        members.map((m) => m.email);
      const sorted = [
        alice.person.email,
        bruno.person.email,
        carla.person.email,
      ].sort((x, y) => x.toLowerCase().localeCompare(y.toLowerCase()));
      let members = await eligibleMembers(env.DB, owner.id, list.id);
      expect(emails(members)).toEqual(sorted);
      expect(
        members.every(
          (m) => m.userId.length > 0 && m.contactId.startsWith("ct_"),
        ),
      ).toBe(true);
      // The member removes the owner (their row removed, and the owner's row follows).
      await endContact(env.DB, alice.person.id, alice.oCt, "removed", 10);
      members = await eligibleMembers(env.DB, owner.id, list.id);
      expect(emails(members)).toEqual(
        sorted.filter((e) => e !== alice.person.email),
      );
      // The owner blocks one.
      await endContact(env.DB, owner.id, carla.ct, "blocked", 11);
      members = await eligibleMembers(env.DB, owner.id, list.id);
      expect(emails(members)).toEqual([bruno.person.email]);
      // Only one directed row ended (a row made inactive by hand): still not eligible.
      await env.DB.prepare(
        "UPDATE contact SET status = 'removed' WHERE id = ?1",
      )
        .bind(bruno.oCt)
        .run();
      expect(await eligibleMembers(env.DB, owner.id, list.id)).toEqual([]);
    });

    it("never resolves the members of a list that is not the owner's", async () => {
      const owner = await person("p10-sl-e2", "Proprio Elig");
      const stranger = await person("p10-sl-e3", "Voleur Elig");
      const a = await pairWith(owner, "Alice Proprio Elig");
      const list = await listOf(owner, [a.person]);
      expect(await eligibleMembers(env.DB, stranger.id, list.id)).toEqual([]);
      expect(await getListForOwner(env.DB, stranger.id, list.id)).toBeNull();
    });

    it("gives a digest that changes with the set and not with the order", async () => {
      const ids = ["usr-b", "usr-a", "usr-c"];
      const one = await membersDigest(ids);
      expect(one).toMatch(/^[0-9a-f]{64}$/);
      expect(await membersDigest([...ids].reverse())).toBe(one);
      expect(await membersDigest(ids.slice(0, 2))).not.toBe(one);
      expect(await membersDigest([])).toMatch(/^[0-9a-f]{64}$/);
      // The sorted ids joined by LF, hashed.
      const bytes = new TextEncoder().encode("usr-a\nusr-b\nusr-c");
      const expected = [
        ...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      ]
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
      expect(one).toBe(expected);
    });
  });

  describe("resolveListByName and listLists", () => {
    it("finds a list by its name key among its owner's lists only", async () => {
      const owner = await person("p10-sl-v", "Resolu");
      const other = await person("p10-sl-v2", "Autre Resolu");
      const a = await pairWith(owner, "Alice Resolu");
      const b = await pairWith(other, "Bruno Resolu");
      const mine = await listOf(owner, [a.person], NAME);
      const theirs = await listOf(other, [b.person], NAME);
      expect(
        await resolveListByName(env.DB, owner.id, "Équipe  Marketing"),
      ).toEqual({
        id: mine.id,
        name: NAME,
      });
      expect(await resolveListByName(env.DB, other.id, NAME)).toEqual({
        id: theirs.id,
        name: NAME,
      });
      expect(
        await resolveListByName(env.DB, owner.id, "equipe marketing"),
      ).toBeNull();
      expect(await resolveListByName(env.DB, owner.id, "inconnue")).toBeNull();
      expect(await resolveListByName(env.DB, owner.id, "")).toBeNull();
    });

    it("lists the owner's lists by name with the member count and the count who would receive today", async () => {
      const owner = await person("p10-sl-l", "Listeur");
      const other = await person("p10-sl-l2", "Autre Listeur");
      const a = await pairWith(owner, "Alice Listeur");
      const b = await pairWith(owner, "Bruno Listeur");
      await listOf(owner, [a.person, b.person], "zèbre");
      await listOf(owner, [a.person], "abeille");
      await listOf(other, [], "invisible");
      await endContact(env.DB, owner.id, b.ct, "removed", 5);
      const rows = await listLists(env.DB, owner.id);
      expect(
        rows.map((row) => [row.name, row.memberCount, row.eligibleCount]),
      ).toEqual([
        ["abeille", 1, 1],
        ["zèbre", 2, 1],
      ]);
    });
  });
});
