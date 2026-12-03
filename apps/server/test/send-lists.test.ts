// Send lists (plan 10-08, BRIEF-02 first half; decisions F4, F5, G13, G14, G17 of phase 10; UI-SPEC D160).
// « core »: the management functions and the member resolution, owner in every statement. « pages »:
// the web pages of a list, owner only, same-origin POSTs, confirmed contacts only, and the list name
// nowhere but on its owner's pages. A list is the owner's own label: never a log line, a mail or
// another person's page.
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import { endContact } from "../src/core/contacts.ts";
import { LIMITS } from "../src/core/policy/limits.ts";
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
import { testOutbox } from "../src/email/sender.ts";
import { captureConsole } from "./helpers/oauth-flow.ts";
import { insertContactPair } from "./helpers/phase3.ts";
import { type Person, person } from "./helpers/phase3-journey.ts";
import { listOf } from "./helpers/phase10.ts";
import { decode, h1Of, page, post } from "./helpers/signin.ts";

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

function strip(html: string): string {
  return decode(html.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

// The member checkboxes of the page of a list: the contact id each carries and whether it is checked.
function checkboxes(html: string): { contact: string; checked: boolean }[] {
  return [
    ...html.matchAll(
      /<input id="membre-\d+" type="checkbox" name="membre-\d+" value="(ct_[A-Za-z0-9_-]{22})"( checked="")?/g,
    ),
  ].map((match) => ({
    contact: match[1] ?? "",
    checked: match[2] !== undefined,
  }));
}

function memberFields(contacts: readonly string[]): Record<string, string> {
  return Object.fromEntries(
    contacts.map((contact, index) => [`membre-${index}`, contact]),
  );
}

const CANARY = "KANARILISTE";
// Letters only: a display name with a digit is not a safe name (safeLabel) and gets no helper.
const PAGE_NAMES = ["Alice", "Bruno", "Carla", "Diane", "Elsa"];

describe("pages", () => {
  afterEach(() => {
    captureConsole().restore();
  });

  async function owned(prefix: string, members = 2) {
    const owner = await person(`p10-sp-${prefix}`, "Proprio Pages");
    const others = [];
    for (let index = 0; index < members; index += 1) {
      const other = await person(
        `p10-sp-${prefix}m`,
        `${PAGE_NAMES[index] ?? "Zoé"} Pages`,
      );
      const ids = await insertContactPair(owner.id, other.id);
      others.push({ person: other, ct: ids.aToB, oCt: ids.bToA });
    }
    return { owner, others };
  }

  describe("GET /listes", () => {
    it("sends a visitor to sign-in with the page as next, and every sub-page to the list page", async () => {
      const { response } = await page("/listes");
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(
        "/connexion?next=%2Flistes",
      );
      const id = "ls_AAAAAAAAAAAAAAAAAAAAAA";
      for (const path of [`/listes/${id}`, `/listes/${id}/supprimer`]) {
        const visit = await page(path);
        expect(visit.response.status).toBe(302);
        expect(visit.response.headers.get("location")).toBe(
          `/connexion?next=${encodeURIComponent(`/listes/${id}`)}`,
        );
      }
      const malformed = await page("/listes/pas-un-id/supprimer");
      expect(malformed.response.headers.get("location")).toBe(
        "/connexion?next=%2Flistes",
      );
    });

    it("shows the empty state, the lead and the create form to a person with no list", async () => {
      const owner = await person("p10-sp-empty", "Sans Liste");
      const { response, html } = await page("/listes", owner.cookie);
      expect(response.status).toBe(200);
      expect(h1Of(html)).toBe("Listes d'envoi");
      expect(decode(html)).toContain("<title>Listes d'envoi — ");
      const text = strip(html);
      expect(text).toContain(
        "Une liste regroupe des contacts confirmés. Un brief envoyé à une liste part en un message séparé pour chaque membre : personne ne voit les autres membres ni le nom de la liste.",
      );
      expect(text).toContain("Aucune liste pour le moment.");
      expect(html).toContain('<form method="post" action="/listes">');
      expect(text).toContain("Nom de la nouvelle liste");
      expect(html).toMatch(
        /<button class="btn btn--secondary" type="submit">Créer la liste<\/button>/,
      );
      // The page belongs to the « Contacts » entry of the navigation.
      expect(html).toContain('aria-current="page"');
    });

    it("lists the owner's lists by name with the counts, and a Gérer link that names the list for a screen reader", async () => {
      const { owner, others } = await owned("rows");
      const [a, b] = others;
      const list = await listOf(
        owner,
        [a?.person ?? owner, b?.person ?? owner],
        "Zèbre & Cie",
      );
      await endContact(env.DB, owner.id, b?.ct ?? "", "removed", 10);
      const { html } = await page("/listes", owner.cookie);
      expect(html).toContain('<h2 class="row-title">Zèbre &amp; Cie</h2>');
      const text = strip(html);
      expect(text).toContain("2 membres · 1 recevrait un brief aujourd'hui");
      expect(html).toContain(
        `<a class="btn btn--secondary" href="/listes/${list.id}">Gérer<span class="sr-only"> la liste Zèbre &amp; Cie</span></a>`,
      );
    });
  });

  describe("POST /listes", () => {
    it("creates the list and redirects to its page with the flash", async () => {
      const owner = await person("p10-sp-new", "Créateur Pages");
      const response = await post(
        "/listes",
        { nom: NAME },
        { cookie: owner.cookie },
      );
      expect(response.status).toBe(303);
      const location = response.headers.get("location") ?? "";
      expect(location).toMatch(/^\/listes\/ls_[A-Za-z0-9_-]{22}\?msg=creee$/);
      const view = await page(location, owner.cookie);
      expect(h1Of(view.html)).toBe(NAME);
      expect(view.html).toMatch(
        /<div class="alert alert--success" role="status"/,
      );
      expect(strip(view.html)).toContain("Liste créée.");
    });

    it("re-renders with the rule sentence and keeps the typed value: twin name, invalid name, and the cap", async () => {
      const owner = await person("p10-sp-rule", "Règles Pages");
      expect(
        (await post("/listes", { nom: NAME }, { cookie: owner.cookie })).status,
      ).toBe(303);
      const twin = await post(
        "/listes",
        { nom: "  ÉQUIPE marketing" },
        { cookie: owner.cookie },
      );
      expect(twin.status).toBe(422);
      const twinHtml = await twin.text();
      expect(strip(twinHtml)).toContain("Vous avez déjà une liste de ce nom.");
      expect(twinHtml).toContain('role="alert"');
      expect(twinHtml).toContain('value="  ÉQUIPE marketing"');
      const bad = await post(
        "/listes",
        { nom: "a\nb" },
        { cookie: owner.cookie },
      );
      expect(bad.status).toBe(422);
      expect(strip(await bad.text())).toContain(
        "Le nom d'une liste tient sur une ligne, entre 1 et 60 caractères.",
      );
      for (let index = 1; index < LIMITS.listsPerUser; index += 1) {
        expect(
          (
            await post(
              "/listes",
              { nom: `liste ${index}` },
              { cookie: owner.cookie },
            )
          ).status,
        ).toBe(303);
      }
      const capped = await post(
        "/listes",
        { nom: "de trop" },
        { cookie: owner.cookie },
      );
      expect(capped.status).toBe(422);
      expect(strip(await capped.text())).toContain(
        `Vous avez déjà ${LIMITS.listsPerUser} listes. Supprimez-en une pour en créer une autre.`,
      );
      expect((await listLists(env.DB, owner.id)).length).toBe(
        LIMITS.listsPerUser,
      );
    });
  });

  describe("GET /listes/:id", () => {
    it("offers the active mutual contacts as checkboxes (members checked, a chosen name as helper) and lists the ended members apart", async () => {
      const { owner, others } = await owned("detail", 4);
      const [a, b, c, d] = others;
      if (!a || !b || !c || !d) {
        throw new Error("contacts");
      }
      // A stranger's contact never shows; a blocked contact is not offered.
      const stranger = await person("p10-sp-detail-s", "Voisin Pages");
      const foreign = await person("p10-sp-detail-f", "Étranger Pages");
      await insertContactPair(stranger.id, foreign.id);
      const list = await listOf(
        owner,
        [a.person, b.person, c.person],
        "équipe détail",
      );
      await endContact(env.DB, owner.id, c.ct, "removed", 10);
      await endContact(env.DB, owner.id, d.ct, "blocked", 11);
      const { response, html } = await page(`/listes/${list.id}`, owner.cookie);
      expect(response.status).toBe(200);
      expect(h1Of(html)).toBe("équipe détail");
      const boxes = checkboxes(html);
      expect(boxes.map((box) => box.contact).sort()).toEqual(
        [a.ct, b.ct].sort(),
      );
      expect(boxes.every((box) => box.checked)).toBe(true);
      expect(html).toContain("<legend>Membres</legend>");
      expect(decode(html)).toContain("Alice Pages (nom choisi par ce contact)");
      // Ended members: listed apart, by e-mail, and no checkbox.
      const text = strip(html);
      expect(text).toContain("Ne recevront rien (contact terminé ou bloqué) :");
      expect(html).toMatch(new RegExp(`<li>${c.person.email}</li>`));
      expect(html).not.toContain(foreign.email);
      expect(html).not.toContain(d.person.email);
      expect(html).toContain("Enregistrer les membres");
      expect(html).toContain(`action="/listes/${list.id}/membres"`);
      expect(html).toContain(`action="/listes/${list.id}/renommer"`);
      expect(html).toContain(`href="/listes/${list.id}/supprimer"`);
      expect(html).toContain("Supprimer la liste");
    });

    it("tells a person with no confirmed contact where to add one, instead of an empty form", async () => {
      const owner = await person("p10-sp-nocontact", "Sans Contact");
      const created = await createList(env.DB, owner.id, "vide", 1);
      if (!created.ok) {
        throw new Error("list");
      }
      const { html } = await page(`/listes/${created.id}`, owner.cookie);
      expect(strip(html)).toContain(
        "Vous n'avez pas encore de contact confirmé.",
      );
      expect(html).toContain('href="/contacts"');
      expect(html).not.toContain("Enregistrer les membres");
    });
  });

  describe("POST /listes/:id/membres, /renommer, /supprimer", () => {
    it("sets the members and redirects with the flash", async () => {
      const { owner, others } = await owned("set", 3);
      const created = await createList(env.DB, owner.id, "à remplir", 1);
      if (!created.ok) {
        throw new Error("list");
      }
      const response = await post(
        `/listes/${created.id}/membres`,
        memberFields(others.map((other) => other.ct)),
        { cookie: owner.cookie },
      );
      expect(response.status).toBe(303);
      expect(response.headers.get("location")).toBe(
        `/listes/${created.id}?msg=membres`,
      );
      expect(await membersOf(created.id)).toEqual(
        others.map((o) => o.ct).sort(),
      );
      const view = await page(
        `/listes/${created.id}?msg=membres`,
        owner.cookie,
      );
      expect(strip(view.html)).toContain("Membres enregistrés.");
      // Unchecking everything empties the list.
      const emptied = await post(
        `/listes/${created.id}/membres`,
        {},
        { cookie: owner.cookie },
      );
      expect(emptied.status).toBe(303);
      expect(await membersOf(created.id)).toEqual([]);
    });

    it("refuses a forged contact id with one sentence, changes nothing, and refuses more than ten members", async () => {
      const { owner, others } = await owned("forge", 2);
      const stranger = await person("p10-sp-forge-s", "Voisin Forge");
      const foreign = await person("p10-sp-forge-f", "Étranger Forge");
      const theirs = await insertContactPair(stranger.id, foreign.id);
      const list = await listOf(owner, [others[0]?.person ?? owner]);
      const before = await membersOf(list.id);
      for (const forged of [
        theirs.aToB,
        "ct_AAAAAAAAAAAAAAAAAAAAAA",
        "n'importe quoi",
      ]) {
        const response = await post(
          `/listes/${list.id}/membres`,
          memberFields([others[0]?.ct ?? "", forged]),
          { cookie: owner.cookie },
        );
        expect(response.status).toBe(422);
        const html = await response.text();
        expect(strip(html)).toContain("Ce contact ne peut pas être ajouté.");
        expect(html).not.toContain(foreign.email);
      }
      expect(await membersOf(list.id)).toEqual(before);
      const eleven = Array.from(
        { length: LIMITS.listMembers + 1 },
        (_, index) => `ct_${String(index).padStart(22, "A")}`,
      );
      const capped = await post(
        `/listes/${list.id}/membres`,
        memberFields(eleven),
        { cookie: owner.cookie },
      );
      expect(capped.status).toBe(422);
      expect(strip(await capped.text())).toContain(
        `Une liste compte au plus ${LIMITS.listMembers} membres.`,
      );
      expect(await membersOf(list.id)).toEqual(before);
    });

    it("renames a list, refuses a twin or an invalid name with the rule sentence, keeps the members", async () => {
      const { owner, others } = await owned("ren", 1);
      const list = await listOf(
        owner,
        [others[0]?.person ?? owner],
        "ancien nom",
      );
      await createList(env.DB, owner.id, "autre liste", 1);
      const ok = await post(
        `/listes/${list.id}/renommer`,
        { nom: "Nouveau nom" },
        { cookie: owner.cookie },
      );
      expect(ok.status).toBe(303);
      expect(ok.headers.get("location")).toBe(
        `/listes/${list.id}?msg=renommee`,
      );
      expect((await getListForOwner(env.DB, owner.id, list.id))?.name).toBe(
        "Nouveau nom",
      );
      expect(await membersOf(list.id)).toEqual([others[0]?.ct]);
      const twin = await post(
        `/listes/${list.id}/renommer`,
        { nom: "AUTRE liste" },
        { cookie: owner.cookie },
      );
      expect(twin.status).toBe(422);
      expect(strip(await twin.text())).toContain(
        "Vous avez déjà une liste de ce nom.",
      );
      const bad = await post(
        `/listes/${list.id}/renommer`,
        { nom: "" },
        { cookie: owner.cookie },
      );
      expect(bad.status).toBe(422);
      expect((await getListForOwner(env.DB, owner.id, list.id))?.name).toBe(
        "Nouveau nom",
      );
    });

    it("asks before deleting (keep first, delete primary), then deletes and redirects with the flash", async () => {
      const { owner, others } = await owned("del", 1);
      const list = await listOf(
        owner,
        [others[0]?.person ?? owner],
        "à supprimer",
      );
      const { response, html } = await page(
        `/listes/${list.id}/supprimer`,
        owner.cookie,
      );
      expect(response.status).toBe(200);
      expect(h1Of(html)).toBe("Supprimer la liste « à supprimer » ?");
      expect(strip(html)).toContain(
        "Les messages déjà envoyés ne changent pas.",
      );
      const keep = html.indexOf("Garder la liste");
      const remove = html.indexOf("Supprimer</button>");
      expect(keep).toBeGreaterThan(-1);
      expect(remove).toBeGreaterThan(keep);
      expect(html).toContain(`href="/listes/${list.id}"`);
      expect(html).toMatch(
        /<button class="btn btn--primary" type="submit">Supprimer<\/button>/,
      );
      // GET never writes.
      expect(await getListForOwner(env.DB, owner.id, list.id)).not.toBeNull();
      const done = await post(
        `/listes/${list.id}/supprimer`,
        {},
        { cookie: owner.cookie },
      );
      expect(done.status).toBe(303);
      expect(done.headers.get("location")).toBe("/listes?msg=supprimee");
      expect(await getListForOwner(env.DB, owner.id, list.id)).toBeNull();
      const after = await page("/listes?msg=supprimee", owner.cookie);
      expect(strip(after.html)).toContain("Liste supprimée.");
    });
  });

  describe("origin and ownership", () => {
    it("refuses a cross-origin POST with the 403 page and changes nothing", async () => {
      const { owner, others } = await owned("csrf", 2);
      const list = await listOf(
        owner,
        [others[0]?.person ?? owner],
        "protégée",
      );
      const cross = {
        cookie: owner.cookie,
        headers: { Origin: "https://evil.example" },
      };
      for (const [path, fields] of [
        ["/listes", { nom: "pirate" }],
        [`/listes/${list.id}/membres`, memberFields([others[1]?.ct ?? ""])],
        [`/listes/${list.id}/renommer`, { nom: "pirate" }],
        [`/listes/${list.id}/supprimer`, {}],
      ] as const) {
        const response = await post(path, fields, cross);
        expect(response.status, path).toBe(403);
      }
      const noOrigin = await post(
        `/listes/${list.id}/supprimer`,
        {},
        { cookie: owner.cookie, withOrigin: false },
      );
      expect(noOrigin.status).toBe(403);
      const view = await getListForOwner(env.DB, owner.id, list.id);
      expect(view?.name).toBe("protégée");
      expect(view?.members.length).toBe(1);
      expect((await listLists(env.DB, owner.id)).length).toBe(1);
    });

    it("answers another person's list, and an unknown one, with the same 404 page, for every page and POST", async () => {
      const { owner, others } = await owned("own", 1);
      const list = await listOf(owner, [others[0]?.person ?? owner], "secrète");
      const stranger = await person("p10-sp-own-s", "Intrus Pages");
      const unknown = "ls_AAAAAAAAAAAAAAAAAAAAAA";
      // The owner reaches the very pages the stranger is refused (the 404 is not a missing route).
      for (const path of [
        `/listes/${list.id}`,
        `/listes/${list.id}/supprimer`,
      ]) {
        expect((await page(path, owner.cookie)).response.status, path).toBe(
          200,
        );
      }
      const bodies: string[] = [];
      for (const id of [list.id, unknown]) {
        for (const path of [`/listes/${id}`, `/listes/${id}/supprimer`]) {
          const visit = await page(path, stranger.cookie);
          expect(visit.response.status, path).toBe(404);
          bodies.push(visit.html.replaceAll(id, "ID"));
        }
        for (const [path, fields] of [
          [`/listes/${id}/membres`, memberFields([others[0]?.ct ?? ""])],
          [`/listes/${id}/renommer`, { nom: "volée" }],
          [`/listes/${id}/supprimer`, {}],
        ] as const) {
          const response = await post(path, fields, {
            cookie: stranger.cookie,
          });
          expect(response.status, path).toBe(404);
        }
      }
      // One page for the list of another person and for an unknown id.
      expect(new Set(bodies).size).toBe(1);
      expect(bodies[0]).not.toContain("secrète");
      const view = await getListForOwner(env.DB, owner.id, list.id);
      expect(view?.name).toBe("secrète");
      expect(view?.members.length).toBe(1);
    });
  });

  describe("privacy of the name", () => {
    it("shows the name to its owner and nowhere else: no log line, no e-mail, no other person's page", async () => {
      const { owner, others } = await owned("priv", 2);
      const [a, b] = others;
      if (!a || !b) {
        throw new Error("contacts");
      }
      const stranger = await person("p10-sp-priv-s", "Curieux Pages");
      const capture = captureConsole();
      const mails = testOutbox().length;
      const name = `${CANARY} équipe`;
      const created = await post(
        "/listes",
        { nom: name },
        { cookie: owner.cookie },
      );
      const location = created.headers.get("location") ?? "";
      const id = location.slice("/listes/".length).split("?")[0] ?? "";
      await post(`/listes/${id}/membres`, memberFields([a.ct, b.ct]), {
        cookie: owner.cookie,
      });
      await post(
        `/listes/${id}/renommer`,
        { nom: `${CANARY} renommée` },
        { cookie: owner.cookie },
      );
      expect(h1Of((await page(`/listes/${id}`, owner.cookie)).html)).toBe(
        `${CANARY} renommée`,
      );
      expect((await page("/listes", owner.cookie)).html).toContain(
        `${CANARY} renommée`,
      );
      // A twin and an invalid name are refused: their text is not logged either.
      await post(
        "/listes",
        { nom: `${CANARY} RENOMMÉE` },
        { cookie: owner.cookie },
      );
      await post(
        "/listes",
        { nom: `${CANARY}\nligne` },
        { cookie: owner.cookie },
      );
      // The members and a stranger see none of it, on any page they have.
      for (const viewer of [a.person, b.person, stranger]) {
        for (const path of [
          "/listes",
          "/contacts",
          "/messages",
          "/envois",
          "/installer",
        ]) {
          const visit = await page(path, viewer.cookie);
          expect(visit.html, `${path} for a ${viewer.name}`).not.toContain(
            CANARY,
          );
        }
      }
      expect((await page("/listes", stranger.cookie)).html).not.toContain(id);
      await post(`/listes/${id}/supprimer`, {}, { cookie: owner.cookie });
      expect(capture.text()).not.toContain(CANARY);
      expect(capture.text()).not.toContain(id);
      expect(capture.text()).not.toContain(a.person.email);
      // The closed outcomes are logged, nothing else of the list.
      expect(capture.text()).toContain('"event":"list_change"');
      expect(testOutbox().length).toBe(mails);
      expect(JSON.stringify(testOutbox().slice(mails))).not.toContain(CANARY);
    });
  });

  describe("entry from /contacts", () => {
    it("carries the « Listes d'envoi » header link once, as a link button", async () => {
      const owner = await person("p10-sp-entry", "Entrée Pages");
      const { html } = await page("/contacts", owner.cookie);
      expect(strip(html)).toContain("Listes d'envoi");
      expect((html.match(/href="\/listes"/g) ?? []).length).toBe(1);
      expect(decode(html)).toMatch(
        /<a class="btn btn--link" href="\/listes">Listes d'envoi<\/a>/,
      );
    });
  });
});
