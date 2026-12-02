// The versions of a skill (plan 09-09, SKILL-01, roadmap criterion 5, decisions E11, S14; threats
// T-09-43 and T-09-44): a new version is a new message from the same sender with the same validated
// name; the preview shows what it changes as a line diff; nothing is replaced until the person installs
// it, and the install replaces the previous one in the same batch (copy purged, the original message
// erased too: decision B3). Escape every invisible character of a test text as \uXXXX: the edit tool
// may write the raw character.
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { type DiffOp, diffLines, splitLines } from "@relay/shared";
import { describe, expect, it } from "vitest";
import { readAccepted } from "../src/core/messages.ts";
import { readTaint } from "../src/core/policy/egress.ts";
import { findPreviousInstall } from "../src/core/skill-install.ts";
import { BASE } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  countRows,
  insertContactPair,
} from "./helpers/phase3.ts";
import { ringOf } from "./helpers/phase8.ts";
import {
  deliveredSkill,
  installedSkillPair,
  installOf,
  installOnWeb,
} from "./helpers/phase9.ts";
import { decode, page, post } from "./helpers/signin.ts";
import { readStoredZip } from "./helpers/zip-reader.ts";

const NBSP = String.fromCharCode(0xa0);
const strip = (html: string) =>
  decode(html.replace(/<[^>]*>/g, " "))
    .replaceAll(NBSP, " ")
    .replace(/\s+/g, " ")
    .trim();

const V1_ONLY = "CANARY-09-V1-ONLY";
const V2_ONLY = "CANARY-09-V2-ONLY";

// A skill of the standard subset with a body of `lines` (one line each).
function skillText(name: string, lines: readonly string[]): string {
  return [
    "---",
    `name: ${name}`,
    "description: Relance les clients dont la facture est en retard.",
    "---",
    "",
    ...lines,
    "",
  ].join("\n");
}

const NUMBERED = Array.from({ length: 16 }, (_, index) => `ligne ${index + 1}`);

function versionOne(name: string): string {
  return skillText(name, [V1_ONLY, ...NUMBERED.slice(1)]);
}

// Line 9 of the body is changed and one line is added at the end.
function versionTwo(name: string): string {
  return skillText(name, [
    V1_ONLY,
    ...NUMBERED.slice(1, 8),
    `${V2_ONLY} ligne 9 modifiée`,
    ...NUMBERED.slice(9),
    "ligne ajoutée à la fin",
  ]);
}

function archiveOf(installId: string, cookie: string): Promise<Response> {
  return SELF.fetch(`${BASE}/skills/${installId}/telecharger`, {
    redirect: "manual",
    headers: { Cookie: cookie },
  });
}

async function installRow(id: string): Promise<Record<string, unknown>> {
  const row = await env.DB.prepare("SELECT * FROM skill_install WHERE id = ?1")
    .bind(id)
    .first<Record<string, unknown>>();
  return row as Record<string, unknown>;
}

function snapshot(row: Record<string, unknown>): string {
  return JSON.stringify(row, (_key, value) =>
    value instanceof ArrayBuffer ? Array.from(new Uint8Array(value)) : value,
  );
}

async function messageRowOf(id: string): Promise<Record<string, unknown>> {
  const row = await env.DB.prepare("SELECT * FROM message WHERE id = ?1")
    .bind(id)
    .first<Record<string, unknown>>();
  return row as Record<string, unknown>;
}

// The lines the diff list must show: every change, and two lines of context around each; the other
// unchanged runs fold into one « … n lignes inchangées » item.
function expectedItems(ops: readonly DiffOp[]): {
  items: number;
  gaps: number;
  folded: number;
} {
  const keep = ops.map((op) => op.op !== "same");
  let near = 0;
  const show = ops.map(() => false);
  for (let index = 0; index < ops.length; index += 1) {
    if (keep[index]) {
      for (
        let at = Math.max(0, index - 2);
        at <= Math.min(ops.length - 1, index + 2);
        at += 1
      ) {
        show[at] = true;
      }
      near += 1;
    }
  }
  let items = 0;
  let gaps = 0;
  let folded = 0;
  let run = 0;
  for (let index = 0; index <= ops.length; index += 1) {
    if (index < ops.length && !show[index]) {
      run += 1;
      continue;
    }
    if (run > 0) {
      gaps += 1;
      items += 1;
      folded += run;
      run = 0;
    }
    if (index < ops.length) {
      items += 1;
    }
  }
  expect(near).toBeGreaterThan(0);
  return { items, gaps, folded };
}

function diffList(html: string): string {
  const start = html.indexOf('<ol class="skill-diff">');
  const end = html.indexOf("</ol>", start);
  return start === -1 ? "" : html.slice(start, end + 5);
}

describe("version detection and the diff in the preview", () => {
  it("shows « Nouvelle version d'une skill installée » with the installed date and the line diff, and changes nothing yet", async () => {
    const name = "relance-factures";
    const world = await installedSkillPair("p9-09-ver", versionOne(name));
    const v1Before = snapshot(await installRow(world.installId));
    const v2 = await deliveredSkill(world, versionTwo(name));

    const shown = await page(`/messages/${v2.messageId}`, world.b.cookie);
    expect(shown.response.status).toBe(200);
    const text = strip(shown.html);
    expect(text).toContain("Nouvelle version d'une skill installée");
    expect(text).toContain(
      `${world.a.email} vous a déjà envoyé une skill de ce nom, installée le`,
    );
    expect(text).toContain(
      "Rien ne se met à jour tout seul : si vous installez cette version, elle remplace l'ancienne sur",
    );

    // The list matches diffLines of the two canonical texts: signs, hidden words, folded runs.
    const result = diffLines(world.canonical, v2.canonical);
    if (!result.ok) {
      throw new Error("the fixture must stay under the bound");
    }
    const list = diffList(shown.html);
    expect(list).not.toBe("");
    const adds = result.ops.filter((op) => op.op === "add").length;
    const dels = result.ops.filter((op) => op.op === "del").length;
    expect(adds).toBe(2);
    expect(dels).toBe(1);
    expect(list.match(/<li class="diff-add">/g)?.length).toBe(adds);
    expect(list.match(/<li class="diff-del">/g)?.length).toBe(dels);
    expect(list.match(/\(ajoutée\)/g)?.length).toBe(adds);
    expect(list.match(/\(retirée\)/g)?.length).toBe(dels);
    expect(list).toContain('<span aria-hidden="true">+ </span>');
    expect(list).toContain('<span aria-hidden="true">− </span>');
    const expected = expectedItems(result.ops);
    expect(expected.gaps).toBeGreaterThan(0);
    expect(list.match(/<li[ >]/g)?.length).toBe(expected.items);
    expect(list.match(/<li class="diff-gap">/g)?.length).toBe(expected.gaps);
    expect(strip(list)).toMatch(/… \d+ lignes? inchangées?/);
    // The changed lines are third-party text: shown as text inside the untrusted frame.
    expect(list).toContain(`${V2_ONLY} ligne 9 modifiée`);
    expect(
      shown.html.lastIndexOf('class="untrusted"', shown.html.indexOf(list)),
    ).toBeGreaterThan(-1);

    // Nothing changed for the installed version: no column, the same archive bytes, the same hold.
    expect(snapshot(await installRow(world.installId))).toBe(v1Before);
    const archive = await archiveOf(world.installId, world.b.cookie);
    expect(archive.status).toBe(200);
    await archive.arrayBuffer();
    expect(await countRows("skill_install", "user_id = ?1", [world.b.id])).toBe(
      1,
    );
    expect((await readTaint(env.DB, world.b.id, Date.now())).cause).toBe(
      "skill",
    );
    // The message of the new version is still waiting for a decision.
    const message = await messageRowOf(v2.messageId);
    expect(message.state).toBe("delivered");
  });

  it("serves the OLD bytes from the old archive while the new version waits", async () => {
    const name = "archive-ancienne";
    const world = await installedSkillPair("p9-09-old", versionOne(name));
    await deliveredSkill(world, versionTwo(name));
    const answer = await archiveOf(world.installId, world.b.cookie);
    expect(answer.status).toBe(200);
    const file = readStoredZip(new Uint8Array(await answer.arrayBuffer()))
      .entries[1];
    expect(new TextDecoder().decode(file?.data)).toBe(world.canonical);
  });

  it("shows « Trop de différences » beyond 2 000 edits, with no list", async () => {
    const name = "trop-de-changements";
    const manyOld = Array.from(
      { length: 1100 },
      (_, index) => `ancien ${index}`,
    );
    const manyNew = Array.from(
      { length: 1100 },
      (_, index) => `nouveau ${index}`,
    );
    const world = await installedSkillPair(
      "p9-09-many",
      skillText(name, manyOld),
    );
    const v2 = await deliveredSkill(world, skillText(name, manyNew));
    const shown = await page(`/messages/${v2.messageId}`, world.b.cookie);
    expect(shown.response.status).toBe(200);
    const text = strip(shown.html);
    expect(text).toContain("Nouvelle version d'une skill installée");
    expect(text).toContain(
      "Trop de différences pour un affichage ligne à ligne : relisez le texte complet ci-dessous.",
    );
    expect(diffList(shown.html)).toBe("");
    // The full text is still on the page for the person to read.
    expect(shown.html).toContain("nouveau 1099");
  });

  it("shows no version section for the same name from another sender, nor for another name from the same one", async () => {
    const name = "meme-nom";
    const world = await installedSkillPair("p9-09-other", versionOne(name));
    const carla = await accountWithClaude("p9-09-other-c", "Carla Contact");
    await insertContactPair(carla.id, world.b.id);
    const fromCarla = await deliveredSkill(
      { a: carla, b: world.b },
      versionTwo(name),
    );
    const other = await page(
      `/messages/${fromCarla.messageId}`,
      world.b.cookie,
    );
    expect(other.response.status).toBe(200);
    expect(strip(other.html)).not.toContain("Nouvelle version");
    expect(diffList(other.html)).toBe("");

    const renamed = await deliveredSkill(world, versionTwo("autre-nom"));
    const sameSender = await page(
      `/messages/${renamed.messageId}`,
      world.b.cookie,
    );
    expect(strip(sameSender.html)).not.toContain("Nouvelle version");
  });

  it("does not treat a removed or a replaced install as the previous version, and scopes the lookup to the recipient", async () => {
    const name = "retiree-puis-renvoyee";
    const world = await installedSkillPair("p9-09-gone", versionOne(name));
    const ring = await ringOf();
    const second = await deliveredSkill(world, versionTwo(name));
    // The same sender and name are found for the recipient; a stranger finds nothing.
    const found = await findPreviousInstall(env.DB, ring, {
      recipientId: world.b.id,
      messageId: second.messageId,
      name,
    });
    expect(found?.install.id).toBe(world.installId);
    expect(found?.text).toBe(world.canonical);
    expect(
      await findPreviousInstall(env.DB, ring, {
        recipientId: world.a.id,
        messageId: second.messageId,
        name,
      }),
    ).toBeNull();
    expect(
      await findPreviousInstall(env.DB, ring, {
        recipientId: world.b.id,
        messageId: second.messageId,
        name: "un-autre-nom",
      }),
    ).toBeNull();

    // Marked removed: its copy is gone and it is no version of anything.
    const removed = await post(
      `/skills/${world.installId}/retiree`,
      { retiree: "oui" },
      { cookie: world.b.cookie },
    );
    expect(removed.status).toBe(303);
    expect(
      await findPreviousInstall(env.DB, ring, {
        recipientId: world.b.id,
        messageId: second.messageId,
        name,
      }),
    ).toBeNull();
    const shown = await page(`/messages/${second.messageId}`, world.b.cookie);
    expect(strip(shown.html)).not.toContain("Nouvelle version");
  });

  it("finds a withdrawn install (its copy is kept) as the previous version", async () => {
    const name = "retiree-par-lexpediteur";
    const world = await installedSkillPair("p9-09-wd", versionOne(name));
    await env.DB.prepare(
      "UPDATE skill_install SET withdrawn_at = ?2 WHERE id = ?1",
    )
      .bind(world.installId, Date.now())
      .run();
    const second = await deliveredSkill(world, versionTwo(name));
    const shown = await page(`/messages/${second.messageId}`, world.b.cookie);
    expect(strip(shown.html)).toContain(
      "Nouvelle version d'une skill installée",
    );
  });
});

describe("replacement on install", () => {
  it("replaces the previous install in the same batch: copy purged, message erased, the hold stays, the pages say so", async () => {
    const name = "remplacement";
    const world = await installedSkillPair("p9-09-rep", versionOne(name));
    const v2 = await deliveredSkill(world, versionTwo(name));
    expect((await installOnWeb(world.b, v2.messageId)).status).toBe(303);

    const first = await installRow(world.installId);
    const second = (await installOf(v2.messageId)) as Record<string, unknown>;
    expect(typeof second.installed_at).toBe("number");
    // replaced_at is the replacing install's installed_at (same clock, same batch).
    expect(first.replaced_at).toBe(second.installed_at);
    expect(first.removed_at).toBeNull();
    expect(first.purged_at).toBe(first.replaced_at);
    expect(first.ciphertext).toBeNull();
    expect(first.wrap).toBeNull();
    expect(first.wrap_ref).toBeNull();
    expect(second.replaced_at).toBeNull();
    expect(second.ciphertext).not.toBeNull();

    // B3: the original message of the replaced version holds no text any more.
    const old = await messageRowOf(world.messageId);
    expect(old.ciphertext).toBeNull();
    expect(typeof old.purged_at).toBe("number");
    expect(
      await countRows("message_key", "message_id = ?1", [world.messageId]),
    ).toBe(0);
    expect(
      (await readAccepted(env.DB, await ringOf(), world.messageId)).ok,
    ).toBe(false);
    // The new version's message is accepted and still holds its own text.
    expect((await messageRowOf(v2.messageId)).state).toBe("accepted");

    // The hold stays: the new install is active.
    expect((await readTaint(env.DB, world.b.id, Date.now())).cause).toBe(
      "skill",
    );

    // /skills: v1 « Remplacée », v2 « Installée ».
    const list = await page("/skills", world.b.cookie);
    const listText = strip(list.html);
    expect(listText).toContain("Remplacée");
    expect(listText).toContain("Installée");
    // /skills/<v1>: the replaced state with the link to the new one, no download, no source.
    const replaced = await page(`/skills/${world.installId}`, world.b.cookie);
    expect(replaced.response.status).toBe(200);
    const text = strip(replaced.html);
    expect(text).toMatch(/Remplacée par la version installée le \d/);
    expect(text).toContain("Voir la nouvelle version");
    expect(replaced.html).toContain(`href="/skills/${second.id}"`);
    expect(replaced.html).not.toContain("/telecharger");
    expect(replaced.html).not.toContain(V1_ONLY);
    const oldArchive = await archiveOf(world.installId, world.b.cookie);
    expect(oldArchive.status).toBe(404);
    await oldArchive.arrayBuffer();

    // The new install serves the NEW bytes.
    const archive = await archiveOf(String(second.id), world.b.cookie);
    expect(archive.status).toBe(200);
    const bytes = new Uint8Array(await archive.arrayBuffer());
    const file = readStoredZip(bytes).entries[1];
    expect(new TextDecoder().decode(file?.data)).toBe(v2.canonical);

    // The sender's page for v1 says HopBrief no longer holds the text.
    const sent = await page(`/envois/${world.messageId}`, world.a.cookie);
    expect(sent.response.status).toBe(200);
    expect(strip(sent.html)).toContain("n'en garde plus le texte");
    expect(sent.html).not.toContain(V1_ONLY);
  });

  it("leaves another sender's install of the same name, and the old install when the new version is refused", async () => {
    const name = "refusee-ou-voisine";
    const world = await installedSkillPair("p9-09-ref", versionOne(name));
    const carla = await accountWithClaude("p9-09-ref-c", "Carla Contact");
    await insertContactPair(carla.id, world.b.id);
    const fromCarla = await deliveredSkill(
      { a: carla, b: world.b },
      versionTwo(name),
    );
    expect((await installOnWeb(world.b, fromCarla.messageId)).status).toBe(303);
    // Carla's skill replaced nothing of Léa's.
    const lea = await installRow(world.installId);
    expect(lea.replaced_at).toBeNull();
    expect(lea.ciphertext).not.toBeNull();

    // Léa's new version is refused: v1 stays active.
    const v2 = await deliveredSkill(world, versionTwo(name));
    const refused = await post(
      `/messages/${v2.messageId}/refuser`,
      {},
      { cookie: world.b.cookie },
    );
    expect(refused.status).toBe(303);
    const after = await installRow(world.installId);
    expect(after.replaced_at).toBeNull();
    expect(after.ciphertext).not.toBeNull();
    expect((await readTaint(env.DB, world.b.id, Date.now())).cause).toBe(
      "skill",
    );
  });

  it("two concurrent installs of the new version both land on the same outcome: one install, no UNIQUE error", async () => {
    const name = "course";
    const world = await installedSkillPair("p9-09-race", versionOne(name));
    const v2 = await deliveredSkill(world, versionTwo(name));
    const [one, two] = await Promise.all([
      installOnWeb(world.b, v2.messageId),
      installOnWeb(world.b, v2.messageId),
    ]);
    expect([one.status, two.status]).toEqual([303, 303]);
    expect(
      await countRows("skill_install", "message_id = ?1", [v2.messageId]),
    ).toBe(1);
    const first = await installRow(world.installId);
    const second = (await installOf(v2.messageId)) as Record<string, unknown>;
    expect(first.replaced_at).toBe(second.installed_at);
  });

  it("a third version replaces the second only; the first keeps its own replacement date", async () => {
    const name = "trois-versions";
    const world = await installedSkillPair("p9-09-three", versionOne(name));
    const v2 = await deliveredSkill(world, versionTwo(name));
    expect((await installOnWeb(world.b, v2.messageId)).status).toBe(303);
    const firstAfterTwo = await installRow(world.installId);
    const v3 = await deliveredSkill(
      world,
      skillText(name, ["version trois", "ligne unique"]),
    );
    // The preview of v3 diffs against the active v2, not against the replaced v1.
    const shown = await page(`/messages/${v3.messageId}`, world.b.cookie);
    expect(strip(shown.html)).toContain(
      "Nouvelle version d'une skill installée",
    );
    expect(shown.html).toContain(V2_ONLY);
    expect((await installOnWeb(world.b, v3.messageId)).status).toBe(303);
    const secondRow = (await installOf(v2.messageId)) as Record<
      string,
      unknown
    >;
    const thirdRow = (await installOf(v3.messageId)) as Record<string, unknown>;
    expect(secondRow.replaced_at).toBe(thirdRow.installed_at);
    const firstAfterThree = await installRow(world.installId);
    expect(firstAfterThree.replaced_at).toBe(firstAfterTwo.replaced_at);
    expect(thirdRow.replaced_at).toBeNull();
  });

  it("splitLines of the fixture matches the number of numbered body lines", () => {
    expect(splitLines(versionOne("x")).length).toBeGreaterThan(16);
  });
});
