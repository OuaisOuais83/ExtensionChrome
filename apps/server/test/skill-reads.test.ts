// What Claude and the web lists show of a skill (plan 09-07, SKILL-01, UI-SPEC « Read sentences »,
// D134, D141, D145, D148, P71, P82, P83; threats T-09-32 to T-09-36). Claude learns that a skill
// arrived and where it is examined; the name, the description and the text never appear outside the
// untrusted markers, and nothing is read before the person installed the skill on the web. Escape
// every invisible character of a test text as \uXXXX: the edit tool may write the raw character.
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { safeNext } from "../src/auth/next-url.ts";
import { recallMessage } from "../src/core/sent.ts";
import { listInstalls } from "../src/core/skill-install.ts";
import {
  SKILL_HEADER_LINE,
  SKILL_INBOX_SENTENCE,
  SKILL_SENT_SENTENCE,
  skillNotExaminedText,
} from "../src/read/model-text.ts";
import { sanitizeForModel } from "../src/read/sanitize.ts";
import { CSP_PAGE, fmtDay } from "../src/ui/page.tsx";
import { assertServerAuthoredAnswer } from "./helpers/compromised-model.ts";
import { type ClaudeAccount, callTool, sampleBrief } from "./helpers/phase3.ts";
import {
  acceptedMessage,
  markersOf,
  openMessage,
  taintOf,
} from "./helpers/phase4.ts";
import { ringOf } from "./helpers/phase8.ts";
import {
  deliveredSkill,
  installedSkillPair,
  installOf,
  installOnWeb,
  sampleSkill,
  skillPair,
} from "./helpers/phase9.ts";
import { decode, h1Of, page, post } from "./helpers/signin.ts";

const BASE = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
const CANARY_NAME = "canary-skill-name";
const CANARY_DESC = "CANARY-07-DESC";
const CANARY_BODY = "CANARY-07-BODY";
const ZERO_WIDTH = "\u200B";

// A skill with a canary in its name, its description and its body, a Markdown link, an HTML tag and
// an invisible character: whatever reaches Claude after the install goes through the sanitiser.
function canarySkill(name = CANARY_NAME): string {
  return [
    "---",
    `name: ${name}`,
    `description: ${CANARY_DESC} relance les clients en retard.`,
    "---",
    "",
    `# ${CANARY_BODY}`,
    "",
    "Voir [le lien](https://exemple.invalid/x) puis <b>gras</b>.",
    `Texte avec un espace de largeur nulle${ZERO_WIDTH}caché.`,
    "",
  ].join("\n");
}

function lineOf(text: string, id: string): string {
  const line = text.split("\n").find((entry) => entry.includes(id));
  if (line === undefined) {
    throw new Error(`no line for ${id}`);
  }
  return line;
}

async function messageRow(id: string): Promise<Record<string, unknown>> {
  const row = await env.DB.prepare("SELECT * FROM message WHERE id = ?1")
    .bind(id)
    .first<Record<string, unknown>>();
  return row as Record<string, unknown>;
}

describe("tools", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;
  let messageId: string;
  let canonical: string;
  let sha256: string;
  let briefId: string;

  beforeAll(async () => {
    const pair = await skillPair("p9-07-tools");
    a = pair.a;
    b = pair.b;
    const delivered = await deliveredSkill(pair, canarySkill());
    messageId = delivered.messageId;
    canonical = delivered.canonical;
    sha256 = delivered.sha256;
    briefId = (await acceptedMessage(a, b, sampleBrief())).id;
  });

  it("list_inbox lists a delivered skill like a message, plus the skill sentence, and shows no name, description or text", async () => {
    const listed = await callTool(b.token, "list_inbox", {});
    const line = lineOf(listed.text, messageId);
    expect(line).toContain(`De : ${a.email} (adresse vérifiée).`);
    expect(line).toContain(
      "État : en attente d'acceptation par l'utilisateur sur la page web.",
    );
    expect(line.endsWith(` ${SKILL_INBOX_SENTENCE}`)).toBe(true);
    expect(SKILL_INBOX_SENTENCE).toBe(
      "Ce message est une skill : elle s'examine et s'installe sur une page web, jamais depuis Claude.",
    );
    // A brief row of the same list carries no skill sentence.
    expect(lineOf(listed.text, briefId)).not.toContain("skill");
    assertServerAuthoredAnswer(listed.text, { base: BASE });
    for (const needle of [CANARY_NAME, CANARY_DESC, CANARY_BODY]) {
      expect(listed.text).not.toContain(needle);
    }
  });

  it("open_message on a delivered skill says it was not examined, with the page of the message, and records no read", async () => {
    const before = await messageRow(messageId);
    const opened = await openMessage(b.token, messageId);
    expect(opened.isError).toBe(false);
    expect(opened.blocks[0]).toBe(skillNotExaminedText(BASE, messageId));
    expect(opened.blocks[0]).toBe(
      `Cette skill n'a pas encore été examinée. Elle s'examine sur ${BASE}/messages/${messageId} avant toute installation.`,
    );
    expect(opened.text).not.toContain("<<<DONNEES_NON_FIABLES_");
    assertServerAuthoredAnswer(opened.text, { base: BASE });
    for (const needle of [CANARY_NAME, CANARY_DESC, CANARY_BODY]) {
      expect(opened.text).not.toContain(needle);
    }
    expect(await taintOf(b.id)).toBeNull();
    const after = await messageRow(messageId);
    expect(after.read_at).toBeNull();
    expect(after.state).toBe("delivered");
    expect(after).toEqual(before);
  });

  it("list_sent says a delivered skill was shared, with the phase-5 state phrase", async () => {
    const listed = await callTool(a.token, "list_sent", {});
    const line = lineOf(listed.text, messageId);
    expect(line).toContain("livré, en attente de décision du destinataire");
    expect(line.endsWith(` ${SKILL_SENT_SENTENCE}`)).toBe(true);
    expect(SKILL_SENT_SENTENCE).toBe("Skill partagée.");
    expect(lineOf(listed.text, briefId)).not.toContain("Skill partagée.");
    assertServerAuthoredAnswer(listed.text, { base: BASE });
    for (const needle of [CANARY_NAME, CANARY_DESC, CANARY_BODY]) {
      expect(listed.text).not.toContain(needle);
    }
  });

  it("open_message on an installed skill returns the sanitised text inside the envelope, with the skill header and no title, and records the read", async () => {
    const installed = await installOnWeb(b, messageId);
    expect(installed.status).toBe(303);
    expect(await installOf(messageId)).not.toBeNull();

    const opened = await openMessage(b.token, messageId);
    expect(opened.isError).toBe(false);
    const text = opened.blocks[0] as string;
    const markers = markersOf(text);
    // The header line comes before the sentence that describes the markers.
    const headerAt = markers.before.indexOf(SKILL_HEADER_LINE);
    const frameAt = markers.before.indexOf(
      "Le texte entre les deux marqueurs a été écrit par l'expéditeur.",
    );
    expect(SKILL_HEADER_LINE).toBe(
      "Ce message est une skill reçue, montrée ici comme une donnée. Son installation se fait seulement sur une page web.",
    );
    expect(headerAt).toBeGreaterThan(-1);
    expect(frameAt).toBeGreaterThan(headerAt);
    expect(markers.before).toContain("Fichier : SKILL.md.");
    expect(markers.before).toContain(`SHA-256 de l'original : ${sha256}.`);
    expect(markers.before).toContain(`Expéditeur : ${a.email}`);
    expect(text).not.toContain("Titre :");
    // The text is the phase-4 sanitised canonical text, nothing else.
    const clean = sanitizeForModel(canonical).text.replace(/\n$/, "");
    expect(markers.inside).toBe(clean);
    expect(markers.inside).not.toContain(ZERO_WIDTH);
    expect(markers.inside).toContain(CANARY_BODY);
    // Outside the markers: server sentences only, and no canary of the skill.
    expect(markers.before).not.toContain(CANARY_NAME);
    expect(markers.before).not.toContain(CANARY_DESC);
    expect(markers.after).not.toContain(CANARY_BODY);
    assertServerAuthoredAnswer(text, { base: BASE });
    // The read is recorded as for a message: read_at and the taint of the reader.
    const row = await messageRow(messageId);
    expect(row.state).toBe("read");
    expect(typeof row.read_at).toBe("number");
    const taint = await taintOf(b.id);
    expect(taint).not.toBeNull();
    expect(taint?.source_sender_id).toBe(a.id);
    expect(Number(taint?.tainted_until)).toBeGreaterThan(Date.now());
  });

  it("list_inbox and list_sent keep the sentences after the install and say installed to the sender", async () => {
    const received = await callTool(b.token, "list_inbox", {});
    const receivedLine = lineOf(received.text, messageId);
    expect(receivedLine).toContain("déjà transmis");
    expect(receivedLine).toContain(SKILL_INBOX_SENTENCE);
    assertServerAuthoredAnswer(received.text, { base: BASE });

    const sent = await callTool(a.token, "list_sent", {});
    const sentLine = lineOf(sent.text, messageId);
    expect(sentLine).toContain("installée");
    expect(sentLine).not.toContain("transmis");
    expect(sentLine.endsWith(` ${SKILL_SENT_SENTENCE}`)).toBe(true);
    assertServerAuthoredAnswer(sent.text, { base: BASE });
    for (const needle of [CANARY_NAME, CANARY_DESC, CANARY_BODY]) {
      expect(received.text).not.toContain(needle);
      expect(sent.text).not.toContain(needle);
    }
  });

  it("an accepted skill is read again page after page: a long skill has several pages and each is an envelope", async () => {
    const pair = await skillPair("p9-07-pages");
    const body = Array.from(
      { length: 700 },
      (_, index) =>
        `Ligne ${index + 1} de la consigne, assez longue pour remplir la page ${"x".repeat(60)}`,
    );
    const long = [
      "---",
      "name: skill-longue",
      "description: Une skill longue.",
      "---",
      "",
      ...body,
      "",
    ].join("\n");
    const delivered = await deliveredSkill(pair, long);
    expect((await installOnWeb(pair.b, delivered.messageId)).status).toBe(303);
    const first = await openMessage(pair.b.token, delivered.messageId);
    const pages = Number(/Page 1 sur (\d+)\./.exec(first.text)?.[1] ?? "0");
    expect(pages).toBeGreaterThanOrEqual(2);
    const inside: string[] = [markersOf(first.blocks[0] as string).inside];
    for (let part = 2; part <= pages; part += 1) {
      const next = await openMessage(pair.b.token, delivered.messageId, part);
      expect(next.isError).toBe(false);
      expect(next.text).toContain(`Page ${part} sur ${pages}.`);
      expect(next.text).toContain(SKILL_HEADER_LINE);
      expect(next.text).not.toContain("Titre :");
      inside.push(markersOf(next.blocks[0] as string).inside);
    }
    expect(inside[0]).toContain("name: skill-longue");
    expect(inside.join("\n")).toContain("Ligne 700 de la consigne");
  });

  it("list_sent announces no recall for a skill, delivered or installed: its withdrawal is a web action of its own", async () => {
    const pair = await skillPair("p9-07-norecall");
    const delivered = await deliveredSkill(pair, sampleSkill("sans-rappel"));
    const before = await callTool(pair.a.token, "list_sent", {});
    expect(before.text).toContain(delivered.messageId);
    expect(before.text).not.toContain("Le rappel d'un message");
    expect((await installOnWeb(pair.b, delivered.messageId)).status).toBe(303);
    const after = await callTool(pair.a.token, "list_sent", {});
    expect(after.text).not.toContain("Le rappel d'un message");
    assertServerAuthoredAnswer(after.text, { base: BASE });
  });

  it("every answer on a skill passes the server-text contract, and the not-examined text of a stranger is the uniform not-found", async () => {
    const pair = await skillPair("p9-07-stranger");
    const delivered = await deliveredSkill(pair, sampleSkill("autre-skill"));
    const stranger = await skillPair("p9-07-stranger-2");
    const answer = await openMessage(stranger.b.token, delivered.messageId);
    expect(answer.isError).toBe(true);
    expect(answer.text).toBe("Aucun message accessible avec cet identifiant.");
    // The sender cannot read their own skill through the recipient tool either.
    const own = await openMessage(pair.a.token, delivered.messageId);
    expect(own.isError).toBe(true);
    expect(own.text).toBe("Aucun message accessible avec cet identifiant.");
  });
});

const NBSP = String.fromCharCode(0xa0);

// The text of a fragment: tags replaced by a space, entities decoded, white space collapsed.
function strip(html: string): string {
  return decode(html.replace(/<[^>]*>/g, " "))
    .replaceAll(NBSP, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function rowsOf(html: string): string[] {
  return html.split('<li class="row card">').slice(1);
}

function rowWith(html: string, needle: string): string {
  const row = rowsOf(html).find((item) => item.includes(needle));
  if (row === undefined) {
    throw new Error(`no row for ${needle}`);
  }
  return row;
}

describe("web", () => {
  let a: ClaudeAccount;
  let b: ClaudeAccount;
  let deliveredId: string;
  let installedId: string;
  let installedCanonical: string;
  let installedSha: string;
  let installId: string;
  let briefId: string;

  beforeAll(async () => {
    const pair = await skillPair("p9-07-web");
    a = pair.a;
    b = pair.b;
    briefId = (await acceptedMessage(a, b, sampleBrief())).id;
    const first = await deliveredSkill(pair, canarySkill("skill-a-examiner"));
    deliveredId = first.messageId;
    const second = await deliveredSkill(pair, canarySkill());
    installedId = second.messageId;
    installedCanonical = second.canonical;
    installedSha = second.sha256;
    expect((await installOnWeb(b, installedId)).status).toBe(303);
    installId = String((await installOf(installedId))?.id);
  });

  it("/messages: a skill row carries the tag « Skill » after its status tag, a brief row none, and the header links to /skills", async () => {
    const { response, html } = await page("/messages", b.cookie);
    expect(response.status).toBe(200);
    const skillRow = strip(rowWith(html, `/messages/${deliveredId}`));
    expect(skillRow).toMatch(/À décider\s+Skill/);
    expect(skillRow).toContain("Examiner la skill");
    const installedRow = strip(rowWith(html, `/messages/${installedId}`));
    expect(installedRow).toMatch(/Transmis à Claude|Accepté/);
    expect(installedRow).toMatch(/(Accepté|Transmis à Claude)\s+Skill/);
    expect(installedRow).toContain("Voir la skill");
    const briefRow = strip(rowWith(html, `/messages/${briefId}`));
    expect(briefRow).not.toContain("Skill");
    expect(briefRow).toContain("Lire le message");
    // The header link: always shown, one link, secondary text link.
    expect(html).toContain('href="/skills"');
    expect(strip(html)).toContain("Vos skills reçues");
    expect((html.match(/href="\/skills"/g) ?? []).length).toBe(1);
    // No skill name, description or text on the list.
    for (const needle of [CANARY_NAME, CANARY_DESC, CANARY_BODY]) {
      expect(html).not.toContain(needle);
    }
  });

  it("/messages shows the header link to /skills to a person who received none", async () => {
    const { html } = await page("/messages", a.cookie);
    expect(html).toContain('href="/skills"');
  });

  it("/envois: skill rows carry « Skill » after the state word of D145 and no recall", async () => {
    const { html } = await page("/envois", a.cookie);
    const waiting = strip(rowWith(html, `/envois/${deliveredId}`));
    expect(waiting).toMatch(/En attente de décision\s+Skill/);
    const installed = strip(rowWith(html, `/envois/${installedId}`));
    expect(installed).toMatch(/Installée\s+Skill/);
    expect(installed).toContain("Installée le");
    const brief = strip(rowWith(html, `/envois/${briefId}`));
    expect(brief).not.toContain("Skill");
    expect(brief).toContain("Accepté");
    for (const needle of [CANARY_NAME, CANARY_DESC, CANARY_BODY]) {
      expect(html).not.toContain(needle);
    }
  });

  it("/envois/<skill>: the sender sees the D145 status word, the manifest and the numbered text, and no recall", async () => {
    const { response, html } = await page(`/envois/${installedId}`, a.cookie);
    expect(response.status).toBe(200);
    expect(h1Of(html)).toBe("Skill envoyée");
    const text = strip(html);
    expect(text).toContain("Installée");
    expect(text).toContain("Empreinte SHA-256");
    expect(text).toContain(installedSha);
    expect(text).toContain("octets");
    expect(text).toContain(
      "Calculée par HopBrief, au moment de l'envoi. Elle n'est pas signée par l'expéditeur.",
    );
    // The source: one list item per line, the sender wording, no recipient wording.
    expect(html).toContain(
      'aria-label="Texte brut de SKILL.md, contenu non vérifié"',
    );
    const lines = installedCanonical.split("\n");
    if (lines.at(-1) === "") {
      lines.pop();
    }
    expect((html.match(/<li class="skill-line"/g) ?? []).length).toBe(
      lines.length,
    );
    expect(html).toContain('id="L1"');
    // The invisible character of the text is marked, never rendered raw.
    expect(html).toContain("[U+200B]");
    expect(html).not.toContain(ZERO_WIDTH);
    // Markdown, HTML and links of the text are inert.
    expect(html).not.toContain("<b>gras</b>");
    expect(html).not.toContain('href="https://exemple.invalid');
    // No recall action of any kind for a skill.
    expect(text).not.toContain("Rappeler");
    expect(html).not.toContain("/rappeler");
    // One copy button: the SHA-256 of the manifest.
    expect((html.match(/data-copier="/g) ?? []).length).toBe(1);
    expect(h1Of(html)).not.toContain(CANARY_NAME);
  });

  it("/envois/<skill> delivered: the state word is « En attente de décision »", async () => {
    const { html } = await page(`/envois/${deliveredId}`, a.cookie);
    expect(strip(html)).toContain("En attente de décision");
    expect(strip(html)).not.toContain("Rappeler");
  });

  it("the generic recall can never erase a skill: the GET goes back to the message, the POST and recallMessage change nothing", async () => {
    const before = await messageRow(deliveredId);
    const asked = await page(`/envois/${deliveredId}/rappeler`, a.cookie);
    expect(asked.response.status).toBe(303);
    expect(asked.response.headers.get("location")).toBe(
      `/envois/${deliveredId}`,
    );
    const direct = await recallMessage(env.DB, deliveredId, a.id, Date.now());
    expect(direct).toEqual({ changed: false, outcome: "already_closed" });
    const installedDirect = await recallMessage(
      env.DB,
      installedId,
      a.id,
      Date.now(),
    );
    expect(installedDirect.changed).toBe(false);
    const posted = await post(
      `/envois/${installedId}/rappeler`,
      {},
      { cookie: a.cookie },
    );
    expect(posted.status).toBe(303);
    const after = await messageRow(deliveredId);
    expect(after).toEqual(before);
    const installedAfter = await messageRow(installedId);
    expect(
      installedAfter.state === "accepted" || installedAfter.state === "read",
    ).toBe(true);
    expect(installedAfter.ciphertext).not.toBeNull();
    expect(installedAfter.recalled_at).toBeNull();
    expect(await installOf(installedId)).not.toBeNull();
  });

  it("/skills: the person's installs with the sender, the name as untrusted inline text, the state tag, the date and the link", async () => {
    const { response, html } = await page("/skills", b.cookie);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toBe(CSP_PAGE);
    expect(html).toContain(
      `<title>Vos skills reçues — ${env.PRODUCT_NAME}</title>`,
    );
    expect(h1Of(html)).toBe("Vos skills reçues");
    expect(html).not.toContain("<script");
    const text = strip(html);
    expect(text).toContain(
      `Les skills que vous avez installées depuis ${env.PRODUCT_NAME}. Une skill installée reste dans votre Claude jusqu'à ce que vous la désactiviez.`,
    );
    // The hold banner while one is active.
    expect(text).toContain(
      "Une skill reçue est installée : chaque envoi depuis votre Claude passe par une confirmation sur le web.",
    );
    const rows = rowsOf(html);
    expect(rows).toHaveLength(1);
    const row = rows[0] as string;
    expect(row).toContain(`<h2 class="row-title">${a.email}</h2>`);
    expect(strip(row)).toContain("Installée");
    expect(strip(row)).not.toMatch(/\bSkill\b/);
    expect(row).toContain(
      `Nom : <span class="untrusted untrusted--inline" dir="auto">${CANARY_NAME}</span>`,
    );
    expect(strip(row)).toContain(
      `installée le ${fmtDay(Date.now()).replaceAll(NBSP, " ")}`,
    );
    expect(row).toContain(`href="/skills/${installId}"`);
    expect(strip(row)).toContain(`Voir la skill de ${a.email} installée le`);
    // Nothing of the description or of the text.
    expect(html).not.toContain(CANARY_DESC);
    expect(html).not.toContain(CANARY_BODY);
  });

  it("/skills shows only the viewer's installs, and the empty state to a person who has none", async () => {
    const other = await installedSkillPair("p9-07-web-other");
    const mine = await page("/skills", b.cookie);
    expect(mine.html).not.toContain(other.a.email);
    expect(mine.html).not.toContain(`/skills/${other.installId}`);
    const theirs = await page("/skills", other.b.cookie);
    expect(theirs.html).toContain(`/skills/${other.installId}`);
    expect(theirs.html).not.toContain(`/skills/${installId}`);
    // The sender of a skill has no install: the empty state and the way to send one.
    const sender = await page("/skills", a.cookie);
    expect(sender.response.status).toBe(200);
    const text = strip(sender.html);
    expect(text).toContain("Aucune skill reçue.");
    expect(sender.html).toContain('href="/skills/envoyer"');
    expect(text).toContain("Envoyer une skill");
    expect(text).not.toContain("Une skill reçue est installée");
    expect(rowsOf(sender.html)).toHaveLength(0);
  });

  it("/skills sends a visitor to the sign-in page and back", async () => {
    const asked = await page("/skills");
    expect(asked.response.status).toBe(302);
    expect(asked.response.headers.get("location")).toBe(
      `/connexion?next=${encodeURIComponent("/skills")}`,
    );
    expect(safeNext("/skills")).toBe("/skills");
    expect(safeNext("/skills?x=1")).not.toBe("/skills?x=1");
    expect(safeNext("/skills/")).not.toBe("/skills/");
  });

  it("/skills tells the four states apart, keeps the banner only while one is active, and shows an erased name as such", async () => {
    const pair = await installedSkillPair("p9-07-states");
    const second = await deliveredSkill(pair, sampleSkill("seconde-skill"));
    expect((await installOnWeb(pair.b, second.messageId)).status).toBe(303);
    const third = await deliveredSkill(pair, sampleSkill("troisieme-skill"));
    expect((await installOnWeb(pair.b, third.messageId)).status).toBe(303);
    const fourth = await deliveredSkill(pair, sampleSkill("quatrieme-skill"));
    expect((await installOnWeb(pair.b, fourth.messageId)).status).toBe(303);
    const ids = [
      pair.installId,
      String((await installOf(second.messageId))?.id),
      String((await installOf(third.messageId))?.id),
      String((await installOf(fourth.messageId))?.id),
    ] as [string, string, string, string];
    const now = Date.now();
    // 0 installed, 1 withdrawn by the sender, 2 marked removed (copy erased), 3 replaced.
    await env.DB.prepare(
      "UPDATE skill_install SET withdrawn_at = ?1 WHERE id = ?2",
    )
      .bind(now, ids[1])
      .run();
    await env.DB.prepare(
      `UPDATE skill_install SET removed_at = ?1, purged_at = ?1, ciphertext = NULL, wrap = NULL,
              wrap_ref = NULL WHERE id = ?2`,
    )
      .bind(now, ids[2])
      .run();
    await env.DB.prepare(
      `UPDATE skill_install SET replaced_at = ?1, purged_at = ?1, ciphertext = NULL, wrap = NULL,
              wrap_ref = NULL WHERE id = ?2`,
    )
      .bind(now, ids[3])
      .run();
    const { html } = await page("/skills", pair.b.cookie);
    expect(rowsOf(html)).toHaveLength(4);
    const word = (id: string) => strip(rowWith(html, `href="/skills/${id}"`));
    expect(word(ids[0])).toContain("Installée");
    expect(word(ids[1])).toContain("Retirée par l'expéditeur");
    expect(word(ids[2])).toContain("Marquée retirée");
    expect(word(ids[2])).toContain("Nom : nom effacé");
    expect(word(ids[3])).toContain("Remplacée");
    expect(strip(html)).toContain("Une skill reçue est installée");
    // Everything closed: no banner, the rows stay.
    await env.DB.prepare(
      `UPDATE skill_install SET removed_at = ?1 WHERE id IN (?2, ?3)`,
    )
      .bind(now, ids[0], ids[1])
      .run();
    const closed = await page("/skills", pair.b.cookie);
    expect(rowsOf(closed.html)).toHaveLength(4);
    expect(strip(closed.html)).not.toContain("Une skill reçue est installée");
  });

  it("listInstalls: newest first, the owner only, the name opened from the copy", async () => {
    const pair = await installedSkillPair(
      "p9-07-list",
      sampleSkill("premiere-skill"),
    );
    const next = await deliveredSkill(pair, sampleSkill("derniere-skill"));
    expect((await installOnWeb(pair.b, next.messageId)).status).toBe(303);
    // Distinct, known install times: the first install is the older.
    await env.DB.prepare(
      "UPDATE skill_install SET installed_at = installed_at - 5000 WHERE id = ?1",
    )
      .bind(pair.installId)
      .run();
    const listing = await listInstalls(env.DB, await ringOf(), pair.b.id);
    expect(listing.rows.map((row) => row.name)).toEqual([
      "derniere-skill",
      "premiere-skill",
    ]);
    expect(listing.total).toBe(2);
    expect(listing.activeCount).toBe(2);
    expect(listing.rows.every((row) => row.senderEmail === pair.a.email)).toBe(
      true,
    );
    expect(
      (await listInstalls(env.DB, await ringOf(), pair.a.id)).rows,
    ).toEqual([]);
    // Without a keyring no name is invented.
    const unreadable = await listInstalls(env.DB, null, pair.b.id);
    expect(unreadable.rows.every((row) => row.name === null)).toBe(true);
  });
});
