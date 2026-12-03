// The web composer of a brief (plan 10-11, BRIEF-05 on the web, decisions G22 and I4, UI-SPEC D164,
// threats T-10-51 to T-10-55): /briefs/nouveau shows the templates, the active mutual contacts and the
// owner's usable lists, the six fields, the actions and read once; the POST validates with the very
// functions of the tools (prepareSend, prepareListSend), holds the request and redirects 303 to
// /confirmer/:id, so that nothing ever leaves without the confirmation page. A refusal re-renders 422
// with the rule sentence and every typed value; a body past the bound is refused 413 before parsing.
// Escape every invisible character of a test text as \uXXXX: the edit tool may write the raw character.

import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import {
  BRIEF_LIMITS,
  BRIEF_TEMPLATES,
  type TemplateId,
  templateSkeleton,
} from "@relay/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { LIMITS } from "../src/core/policy/limits.ts";
import { CSP_PAGE } from "../src/ui/page.tsx";
import { BASE, captureConsole } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  countRows,
  insertContactPair,
} from "./helpers/phase3.ts";
import { pendingRows } from "./helpers/phase4.ts";
import {
  heldBrief,
  listOf,
  plainBrief,
  templatedBrief,
} from "./helpers/phase10.ts";
import { decode, freshIp, h1Of, page, post } from "./helpers/signin.ts";

const NBSP = String.fromCharCode(0xa0);
const strip = (html: string) =>
  decode(html.replace(/<[^>]*>/g, " "))
    .replaceAll(NBSP, " ")
    .replace(/\s+/g, " ")
    .trim();

const CANARY = "CANARY-10-11-BODY";
const NO_DESTINATION = "choisissez un destinataire ou une liste.";

async function contactIdOf(owner: string, other: string): Promise<string> {
  const row = await env.DB.prepare(
    "SELECT id FROM contact WHERE owner_id = ?1 AND contact_user_id = ?2",
  )
    .bind(owner, other)
    .first<{ id: string }>();
  return String(row?.id);
}

// The form fields of a brief, as the page names them.
function fields(
  extra: Record<string, string> = {},
  tag = "",
): Record<string, string> {
  const brief = plainBrief(tag);
  return {
    title: brief.title,
    objective: brief.objective,
    context: brief.context,
    decisions: brief.decisions,
    constraints: brief.constraints,
    openQuestions: brief.openQuestions,
    ...extra,
  };
}

function templated(id: TemplateId, tag = ""): Record<string, string> {
  const brief = templatedBrief(id, tag);
  return {
    title: brief.title,
    objective: brief.objective,
    context: brief.context,
    decisions: brief.decisions,
    constraints: brief.constraints,
    openQuestions: brief.openQuestions,
    modele: id,
  };
}

function compose(who: ClaudeAccount, form: Record<string, string>) {
  return post("/briefs/nouveau", form, { cookie: who.cookie });
}

function summaryOf(html: string): string {
  const match =
    /<div class="alert alert--error"[^>]*id="resume-erreurs"[^>]*>(.*?)<\/div>\s*<\/div>/s.exec(
      html,
    );
  return strip(match?.[1] ?? "");
}

describe("GET /briefs/nouveau: the page", () => {
  let owner: ClaudeAccount;
  let paul: ClaudeAccount;
  let zoe: ClaudeAccount;
  let stranger: ClaudeAccount;
  let paulContact: string;
  let zoeContact: string;
  let list: { id: string; name: string };
  let hollow: { id: string; name: string };

  beforeAll(async () => {
    owner = await accountWithClaude("p10-comp-o", "Léa Fondatrice");
    paul = await accountWithClaude("p10-comp-p", "Paul Destinataire");
    zoe = await accountWithClaude("p10-comp-z", "Zoé Seconde");
    stranger = await accountWithClaude("p10-comp-s", "Sam Etranger");
    await insertContactPair(owner.id, paul.id);
    await insertContactPair(owner.id, zoe.id);
    paulContact = await contactIdOf(owner.id, paul.id);
    zoeContact = await contactIdOf(owner.id, zoe.id);
    list = await listOf(owner, [paul, zoe], "Équipe marketing");
    // A list whose only member left: not offered.
    const gone = await accountWithClaude("p10-comp-g", "Gaël Parti");
    hollow = await listOf(owner, [gone], "Liste vide");
    await env.DB.prepare(
      "UPDATE contact SET status = 'removed' WHERE owner_id = ?1 AND contact_user_id = ?2",
    )
      .bind(owner.id, gone.id)
      .run();
  });

  it("shows the structure of D164: templates, destinations, six fields, actions, read once, one primary button", async () => {
    const shown = await page("/briefs/nouveau", owner.cookie);
    expect(shown.response.status).toBe(200);
    expect(shown.response.headers.get("Content-Security-Policy")).toBe(
      CSP_PAGE,
    );
    expect(h1Of(shown.html)).toBe("Écrire un brief");
    const text = strip(shown.html);
    expect(text).toContain(
      "Avant qu'il parte, vous vérifierez le texte exact sur la page suivante.",
    );
    expect(text).toContain("Partir d'un modèle");
    for (const id of ["passation", "freelance", "integration"] as const) {
      expect(shown.html).toContain(`href="/briefs/nouveau?modele=${id}"`);
      expect(text).toContain(BRIEF_TEMPLATES[id].label);
    }
    expect(shown.html).toContain('href="/briefs/nouveau"');
    expect(text).toContain("Sans modèle");
    expect(shown.html).not.toContain('aria-current="true"');
    // The destination radio: the active mutual contacts, then the usable list.
    expect(shown.html).toContain(`value="${paulContact}"`);
    expect(shown.html).toContain(`value="${zoeContact}"`);
    expect(shown.html).toContain(`value="${list.id}"`);
    expect(shown.html).not.toContain(`value="${hollow.id}"`);
    expect(text).toContain(paul.email);
    expect(text).toContain("Équipe marketing");
    expect(text).toContain("2 membres");
    expect(text).not.toContain("Liste vide");
    expect(shown.html).toMatch(/name="destinataire"/);
    // The six fields, the actions and read once.
    for (const name of [
      "title",
      "objective",
      "context",
      "decisions",
      "constraints",
      "openQuestions",
    ]) {
      expect(shown.html, name).toMatch(new RegExp(`name="${name}"`));
    }
    for (const label of [
      "Titre",
      "Objectif",
      "Contexte",
      "Décisions",
      "Contraintes",
      "Questions ouvertes",
      "Actions à suivre (facultatif)",
    ]) {
      expect(text, label).toContain(label);
    }
    expect(text).toContain(
      "Une action par ligne, 10 au plus. Votre contact pourra les cocher.",
    );
    expect(shown.html).toMatch(/name="actions"/);
    expect(shown.html).toMatch(
      /type="checkbox"[^>]*name="read_once"|name="read_once"[^>]*type="checkbox"/,
    );
    expect(text).toContain(
      "Lecture unique : le texte sera effacé après la première lecture",
    );
    expect(text).toContain("Impossible avec des actions à suivre.");
    expect(shown.html.match(/class="btn btn--primary"/g)).toHaveLength(1);
    expect(text).toContain("Vérifier avant l'envoi");
    expect(shown.html).toContain('action="/briefs/nouveau"');
    // No version field outside the version mode.
    expect(shown.html).not.toContain('name="version_de"');
  });

  it("prefills the skeleton of the template, marks the choice and shows its guidance as helpers", async () => {
    const shown = await page("/briefs/nouveau?modele=freelance", owner.cookie);
    expect(shown.response.status).toBe(200);
    const skeleton = templateSkeleton("freelance");
    expect(shown.html).toContain(`>${skeleton.objective}</textarea>`);
    expect(shown.html).toContain(
      `>${skeleton.context.replace(/\n/g, "\n")}</textarea>`,
    );
    expect(shown.html).toContain(
      `href="/briefs/nouveau?modele=freelance" aria-current="true"`,
    );
    expect(strip(shown.html)).toContain("Brief freelance (choisi)");
    expect(shown.html.match(/aria-current="true"/g)).toHaveLength(1);
    const guidance = BRIEF_TEMPLATES.freelance.fields.objective.guidance;
    expect(guidance).toBeDefined();
    expect(strip(shown.html)).toContain(decode(guidance ?? ""));
    expect(shown.html).toMatch(
      /name="modele"[^>]*value="freelance"|value="freelance"[^>]*name="modele"/,
    );
  });

  it("ignores an unknown template: no prefill, no mark", async () => {
    const shown = await page("/briefs/nouveau?modele=inconnu", owner.cookie);
    expect(shown.response.status).toBe(200);
    expect(shown.html).not.toContain('aria-current="true"');
    expect(shown.html).not.toContain("Livrable attendu");
  });

  it("shows the empty state, with the way to add a contact, when there is no contact and no list", async () => {
    const empty = await page("/briefs/nouveau", stranger.cookie);
    expect(empty.response.status).toBe(200);
    expect(strip(empty.html)).toContain(
      "Vous n'avez pas encore de contact confirmé.",
    );
    expect(empty.html).toContain('href="/contacts"');
    expect(strip(empty.html)).toContain("Ajouter un contact");
    expect(empty.html).not.toContain('action="/briefs/nouveau"');
  });

  it("sends a visitor to the sign-in page with the exact path to come back to", async () => {
    const visitor = await page("/briefs/nouveau");
    expect(visitor.response.status).toBe(302);
    expect(visitor.response.headers.get("Location")).toBe(
      `/connexion?next=${encodeURIComponent("/briefs/nouveau")}`,
    );
  });
});

describe("POST /briefs/nouveau: a contact", () => {
  let pair: { a: ClaudeAccount; b: ClaudeAccount };
  let contactB: string;

  beforeAll(async () => {
    const a = await accountWithClaude("p10-comp-ca", "Léa Fondatrice");
    const b = await accountWithClaude("p10-comp-cb", "Paul Destinataire");
    await insertContactPair(a.id, b.id);
    pair = { a, b };
    contactB = await contactIdOf(a.id, b.id);
  });

  it("holds a templated brief with two actions and redirects 303 to its confirmation, sending nothing", async () => {
    const capture = captureConsole();
    let sent: Response;
    try {
      sent = await compose(pair.a, {
        ...templated("freelance", CANARY),
        destinataire: contactB,
        actions: "Relire le contrat\n\nEnvoyer la facture\n",
      });
    } finally {
      capture.restore();
    }
    expect(sent.status).toBe(303);
    const location = sent.headers.get("Location") ?? "";
    expect(location).toMatch(/^\/confirmer\/[0-9a-f]{32}$/);
    const rows = await pendingRows(pair.a.id);
    const row = rows.find((candidate) =>
      location.endsWith(String(candidate.id)),
    );
    expect(row?.canon_v).toBe(4);
    expect(row?.template).toBe("freelance");
    expect(row?.read_once).toBe(0);
    expect(row?.status).toBe("pending");
    expect(await countRows("message", "sender_id = ?1", [pair.a.id])).toBe(0);
    // No log line carries a character of the brief.
    expect(capture.text()).not.toContain(CANARY);
    // The confirmation shows the actions in the content, then sends it.
    const confirm = await page(location, pair.a.cookie);
    expect(confirm.response.status).toBe(200);
    expect(strip(confirm.html)).toContain("Relire le contrat");
    expect(strip(confirm.html)).toContain("Envoyer la facture");
    const confirmed = await post(
      `${location}/envoyer`,
      {},
      { cookie: pair.a.cookie },
    );
    expect(confirmed.status).toBeLessThan(400);
    const stored = await env.DB.prepare(
      "SELECT template, action_count, read_once, canon_v FROM message WHERE sender_id = ?1",
    )
      .bind(pair.a.id)
      .first<{
        template: string | null;
        action_count: number;
        read_once: number;
        canon_v: number;
      }>();
    expect(stored).toEqual({
      template: "freelance",
      action_count: 2,
      read_once: 0,
      canon_v: 4,
    });
  });

  it("holds a plain brief as phase 3 does (canon_v 1) and keeps an identical request as one", async () => {
    const duo = await accountWithClaude("p10-comp-pa", "Léa Fondatrice");
    const other = await accountWithClaude("p10-comp-pb", "Paul Destinataire");
    await insertContactPair(duo.id, other.id);
    const contact = await contactIdOf(duo.id, other.id);
    const form = fields({ destinataire: contact }, "simple");
    const first = await compose(duo, form);
    expect(first.status).toBe(303);
    const again = await compose(duo, form);
    expect(again.status).toBe(303);
    expect(again.headers.get("Location")).toBe(first.headers.get("Location"));
    const rows = await pendingRows(duo.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.canon_v).toBe(1);
    expect(rows[0]?.template).toBeNull();
  });

  it("holds a read-once brief with its option, never as the same request as a plain one", async () => {
    const duo = await accountWithClaude("p10-comp-ra", "Léa Fondatrice");
    const other = await accountWithClaude("p10-comp-rb", "Paul Destinataire");
    await insertContactPair(duo.id, other.id);
    const contact = await contactIdOf(duo.id, other.id);
    const form = fields({ destinataire: contact }, "unique");
    const once = await compose(duo, { ...form, read_once: "on" });
    expect(once.status).toBe(303);
    const row = (await pendingRows(duo.id))[0];
    expect(row?.read_once).toBe(1);
    // The same text as a plain brief is a different request: refused, never merged (phase 10, W1).
    const plain = await compose(duo, form);
    expect(plain.status).toBe(409);
    expect(strip(await plain.text())).toContain("options_differentes");
    expect(await pendingRows(duo.id)).toHaveLength(1);
  });

  it("says so, holding nothing, when the same brief already left today", async () => {
    const duo = await accountWithClaude("p10-comp-da", "Léa Fondatrice");
    const other = await accountWithClaude("p10-comp-db", "Paul Destinataire");
    await insertContactPair(duo.id, other.id);
    const contact = await contactIdOf(duo.id, other.id);
    const form = fields({ destinataire: contact }, "deja");
    const held = await compose(duo, form);
    expect(held.status).toBe(303);
    await post(
      `${held.headers.get("Location")}/envoyer`,
      {},
      { cookie: duo.cookie },
    );
    const again = await compose(duo, form);
    expect(again.status).toBe(409);
    const html = await again.text();
    expect(strip(html)).toContain("Ce brief a déjà été envoyé à ce contact");
    expect(html).toMatch(/href="\/envois\/msg_[A-Za-z0-9_-]{22}"/);
    expect(await pendingRows(duo.id)).toHaveLength(1);
  });

  it("accepts the legal maximal brief of four-byte characters after percent-encoding (I4)", async () => {
    const duo = await accountWithClaude("p10-comp-ma", "Léa Fondatrice");
    const other = await accountWithClaude("p10-comp-mb", "Paul Destinataire");
    await insertContactPair(duo.id, other.id);
    const contact = await contactIdOf(duo.id, other.id);
    const rocket = "\u{1F680}";
    const big = (count: number) => rocket.repeat(count);
    const form = {
      title: big(BRIEF_LIMITS.title.max),
      objective: big(2000),
      context: big(12000),
      decisions: big(4000),
      constraints: big(1999),
      openQuestions: big(1),
      actions: Array.from({ length: 10 }, () => big(300)).join("\r\n"),
      destinataire: contact,
    };
    const body = new URLSearchParams(form).toString();
    expect(new TextEncoder().encode(body).length).toBeGreaterThan(250_000);
    const sent = await SELF.fetch(`${BASE}/briefs/nouveau`, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "CF-Connecting-IP": freshIp(),
        Origin: BASE,
        Cookie: duo.cookie,
      },
      body,
    });
    expect(sent.status).toBe(303);
  });
});

describe("POST /briefs/nouveau: a list", () => {
  it("holds a list send and redirects 303 to its list confirmation, nothing sent before it", async () => {
    const lea = await accountWithClaude("p10-comp-la", "Léa Fondatrice");
    const paul = await accountWithClaude("p10-comp-lb", "Paul Destinataire");
    const zoe = await accountWithClaude("p10-comp-lc", "Zoé Seconde");
    const list = await listOf(lea, [paul, zoe], "Équipe marketing");
    const capture = captureConsole();
    let sent: Response;
    try {
      sent = await compose(
        lea,
        fields({ destinataire: list.id, actions: "Une action" }, CANARY),
      );
    } finally {
      capture.restore();
    }
    expect(sent.status).toBe(303);
    const location = sent.headers.get("Location") ?? "";
    expect(location).toMatch(/^\/confirmer\/[0-9a-f]{32}$/);
    const row = (await pendingRows(lea.id)).find((candidate) =>
      location.endsWith(String(candidate.id)),
    );
    expect(row?.list_id).toBe(list.id);
    expect(row?.canon_v).toBe(4);
    expect(row?.status).toBe("pending");
    expect(await countRows("message", "sender_id = ?1", [lea.id])).toBe(0);
    expect(capture.text()).not.toContain(CANARY);
    expect(capture.text()).not.toContain("Équipe marketing");
    const confirm = await page(location, lea.cookie);
    expect(h1Of(confirm.html)).toBe("Confirmer l'envoi à la liste ?");
    expect(strip(confirm.html)).toContain(paul.email);
    expect(strip(confirm.html)).toContain(zoe.email);
  });
});

describe("POST /briefs/nouveau: the refusals", () => {
  let lea: ClaudeAccount;
  let paul: ClaudeAccount;
  let contactPaul: string;
  let strangerContact: string;
  let strangerList: string;

  beforeAll(async () => {
    lea = await accountWithClaude("p10-comp-fa", "Léa Fondatrice");
    paul = await accountWithClaude("p10-comp-fb", "Paul Destinataire");
    await insertContactPair(lea.id, paul.id);
    contactPaul = await contactIdOf(lea.id, paul.id);
    await listOf(lea, [paul], "Ma liste");
    const sam = await accountWithClaude("p10-comp-fs", "Sam Autre");
    const tia = await accountWithClaude("p10-comp-ft", "Tia Autre");
    await insertContactPair(sam.id, tia.id);
    strangerContact = await contactIdOf(sam.id, tia.id);
    strangerList = (await listOf(sam, [tia], "Liste de Sam")).id;
  });

  async function refused(
    form: Record<string, string>,
    status = 422,
  ): Promise<string> {
    const before = await pendingRows(lea.id);
    const response = await compose(lea, form);
    expect(response.status).toBe(status);
    const html = await response.text();
    expect(h1Of(html)).toBe("Écrire un brief");
    expect(await pendingRows(lea.id)).toHaveLength(before.length);
    return html;
  }

  it("names the missing heading of the template, on its field, keeping every typed value", async () => {
    const html = await refused({
      ...fields({ destinataire: contactPaul, modele: "freelance" }, CANARY),
    });
    const heading = BRIEF_TEMPLATES.freelance.fields.objective.headings[0];
    const sentence = `le modèle Brief freelance attend la rubrique « ${heading} » au début d'une ligne du champ objectif.`;
    expect(summaryOf(html)).toContain(`Brief refusé : ${sentence}`);
    const text = strip(html);
    expect(text).toContain(
      `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}`,
    );
    expect(decode(html)).toContain(
      `>${plainBrief(CANARY).objective}</textarea>`,
    );
    expect(decode(html)).toContain(`value="${plainBrief(CANARY).title}"`);
    expect(html).toMatch(/aria-invalid="true"/);
    expect(html.match(/class="btn btn--primary"/g)).toHaveLength(1);
    expect(html).toContain(`name="modele"`);
  });

  it("refuses an empty title with the brief sentence", async () => {
    const html = await refused(
      fields({ destinataire: contactPaul, title: "  " }, CANARY),
    );
    expect(summaryOf(html)).toContain(
      "Brief refusé : le champ titre est vide.",
    );
    expect(decode(html)).toContain(
      `>${plainBrief(CANARY).objective}</textarea>`,
    );
  });

  it("refuses eleven action lines and keeps the typed actions", async () => {
    const actions = Array.from(
      { length: 11 },
      (_, n) => `Action ${n + 1}`,
    ).join("\n");
    const html = await refused(
      fields({ destinataire: contactPaul, actions }, "a"),
    );
    expect(summaryOf(html)).toContain("Brief refusé : 10 actions au plus.");
    expect(html).toContain("Action 11");
  });

  it("refuses read once with actions, keeping the box checked", async () => {
    const html = await refused(
      fields(
        { destinataire: contactPaul, actions: "Une", read_once: "on" },
        "b",
      ),
    );
    expect(summaryOf(html)).toContain(
      "Brief refusé : un brief à lecture unique ne peut pas avoir d'actions à suivre.",
    );
    expect(html).toMatch(
      /name="read_once"[^>]*checked|checked[^>]*name="read_once"/,
    );
  });

  it("refuses a post without destination, and a forged destination of someone else, with one sentence", async () => {
    for (const destinataire of [
      undefined,
      strangerContact,
      strangerList,
      "ct_forgedforgedforgedforged",
      "tout le monde",
    ]) {
      const html = await refused(
        fields(destinataire === undefined ? {} : { destinataire }, "c"),
      );
      expect(summaryOf(html), String(destinataire)).toContain(
        `Brief refusé : ${NO_DESTINATION}`,
      );
      expect(decode(html)).toContain(
        `>${plainBrief("c").objective}</textarea>`,
      );
    }
  });

  it("refuses an unknown template id with the destination kept", async () => {
    const html = await refused(
      fields({ destinataire: contactPaul, modele: "inconnu" }, "d"),
    );
    expect(summaryOf(html)).toContain("Brief refusé : ce modèle n'existe pas.");
  });

  it("answers 413 for a body past the bound, by Content-Length, before parsing", async () => {
    const response = await SELF.fetch(`${BASE}/briefs/nouveau`, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "CF-Connecting-IP": freshIp(),
        Origin: BASE,
        Cookie: lea.cookie,
      },
      body: new Uint8Array(300_001).fill(0x61),
    });
    expect(response.status).toBe(413);
    expect(h1Of(await response.text())).toBe("Écrire un brief");
    expect(await pendingRows(lea.id)).toHaveLength(0);
  });

  it("answers 413 for a stream without length that goes past the bound", async () => {
    const chunk = new Uint8Array(50_000).fill(0x61);
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent >= 12) {
          controller.close();
          return;
        }
        sent += 1;
        controller.enqueue(chunk);
      },
    });
    const response = await SELF.fetch(`${BASE}/briefs/nouveau`, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "CF-Connecting-IP": freshIp(),
        Origin: BASE,
        Cookie: lea.cookie,
      },
      body: stream,
      // @ts-expect-error duplex is required by the runtime for a streamed request body
      duplex: "half",
    });
    expect(response.status).toBe(413);
    expect(sent).toBeLessThan(12);
  });

  it("refuses a cross-origin post with 403 and a visitor with the sign-in page", async () => {
    const cross = await post(
      "/briefs/nouveau",
      fields({ destinataire: contactPaul }),
      {
        cookie: lea.cookie,
        headers: { Origin: "https://evil.example" },
      },
    );
    expect(cross.status).toBe(403);
    const visitor = await post(
      "/briefs/nouveau",
      fields({ destinataire: contactPaul }),
    );
    expect(visitor.status).toBe(302);
    expect(visitor.headers.get("Location")).toBe(
      `/connexion?next=${encodeURIComponent("/briefs/nouveau")}`,
    );
    expect(await pendingRows(lea.id)).toHaveLength(0);
  });

  it("answers 409 with the phase-4 wording when the held-request cap is reached, creating nothing", async () => {
    const duo = await accountWithClaude("p10-comp-ka", "Léa Fondatrice");
    const other = await accountWithClaude("p10-comp-kb", "Paul Destinataire");
    await insertContactPair(duo.id, other.id);
    const contact = await contactIdOf(duo.id, other.id);
    for (let n = 0; n < LIMITS.openPendings; n += 1) {
      await heldBrief(duo, other, { brief: plainBrief(`plafond-${n}`) });
    }
    const capture = captureConsole();
    let response: Response;
    try {
      response = await compose(
        duo,
        fields({ destinataire: contact }, "plafond-x"),
      );
    } finally {
      capture.restore();
    }
    expect(response.status).toBe(409);
    const html = await response.text();
    expect(strip(html)).toContain(
      `Envoi refusé (limite_attentes) : ${LIMITS.openPendings} envois attendent déjà la confirmation de l'utilisateur pour ce compte. Aucun message n'est parti.`,
    );
    expect(html).toContain('href="/envois-en-attente"');
    expect(await pendingRows(duo.id)).toHaveLength(LIMITS.openPendings);
    expect(capture.text()).not.toContain("plafond-x");
  });
});
