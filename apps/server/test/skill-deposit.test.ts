// The web deposit of a skill (plan 09-05, SKILL-01, UI-SPEC D142, D147, D150, threats T-09-21 to
// T-09-25): /skills/envoyer shows the sender's active mutual contacts, takes a SKILL.md as a file or
// as pasted text, and ends on the same held confirmation as the tool. A refusal re-renders the page
// with the rule sentence; a body over 300 000 bytes is refused before any parsing; a forged contact
// id is refused like an unknown contact; nothing leaves before the confirmation. Escape every
// invisible character of a test text as \uXXXX: the edit tool may write the raw character.
import { env } from "cloudflare:workers";
import { canonicalSkillMarkdown } from "@relay/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { LIMITS } from "../src/core/policy/limits.ts";
import { CSP_PAGE } from "../src/ui/page.tsx";
import { BASE, captureConsole } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  countRows,
  insertContactPair,
  sha256Hex,
} from "./helpers/phase3.ts";
import { pendingRows } from "./helpers/phase4.ts";
import {
  commitSkill,
  postMultipart,
  sampleSkill,
  skillPair,
} from "./helpers/phase9.ts";
import { decode, freshIp, h1Of, page, post } from "./helpers/signin.ts";

const NBSP = String.fromCharCode(0xa0);
const strip = (html: string) =>
  decode(html.replace(/<[^>]*>/g, " "))
    .replaceAll(NBSP, " ")
    .replace(/\s+/g, " ")
    .trim();

const CANARY = "CANARY-09-05-BODY";

async function insertContact(
  owner: string,
  other: string,
  status: "active" | "removed" | "blocked",
): Promise<string> {
  const id = `ct_${btoa(
    String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))),
  )
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")}`;
  await env.DB.prepare(
    `INSERT INTO contact (id, owner_id, contact_user_id, status, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5)`,
  )
    .bind(id, owner, other, status, Date.now())
    .run();
  return id;
}

async function contactIdOf(owner: string, other: string): Promise<string> {
  const row = await env.DB.prepare(
    "SELECT id FROM contact WHERE owner_id = ?1 AND contact_user_id = ?2",
  )
    .bind(owner, other)
    .first<{ id: string }>();
  return String(row?.id);
}

function deposit(
  who: ClaudeAccount,
  contact: string | undefined,
  source: {
    file?: { name: string; bytes: string | Uint8Array };
    text?: string;
  },
) {
  const fields: Record<string, string> = {};
  if (contact !== undefined) {
    fields.contact = contact;
  }
  if (source.text !== undefined) {
    fields.skill_text = source.text;
  }
  return postMultipart(
    "/skills/envoyer",
    {
      fields,
      file: source.file ? { field: "skill_file", ...source.file } : undefined,
    },
    { cookie: who.cookie },
  );
}

function loggedShares(
  lines: string[],
  from: number,
): Record<string, unknown>[] {
  return lines.slice(from).flatMap((line) => {
    try {
      const entry = JSON.parse(line) as Record<string, unknown>;
      return entry.event === "skill_share" ? [entry] : [];
    } catch {
      return [];
    }
  });
}

describe("GET /skills/envoyer", () => {
  let a: ClaudeAccount;
  let mutual: ClaudeAccount;
  let second: ClaudeAccount;
  let oneSided: ClaudeAccount;
  let removed: ClaudeAccount;
  let blocked: ClaudeAccount;
  let reverseRemoved: ClaudeAccount;
  let shown: Awaited<ReturnType<typeof page>>;

  beforeAll(async () => {
    a = await accountWithClaude("p9-dep-a", "Alice Expéditrice");
    mutual = await accountWithClaude("p9-dep-m", "Marc Mutuel");
    second = await accountWithClaude("p9-dep-2", "Zoé Seconde");
    oneSided = await accountWithClaude("p9-dep-1", "Une Face");
    removed = await accountWithClaude("p9-dep-r", "Retiré Contact");
    blocked = await accountWithClaude("p9-dep-b", "Bloqué Contact");
    reverseRemoved = await accountWithClaude("p9-dep-rr", "Inverse Retiré");
    await insertContactPair(a.id, mutual.id);
    await insertContactPair(a.id, second.id);
    await insertContact(a.id, oneSided.id, "active");
    await insertContactPair(a.id, removed.id);
    await env.DB.prepare(
      "UPDATE contact SET status = 'removed' WHERE owner_id = ?1 AND contact_user_id = ?2",
    )
      .bind(a.id, removed.id)
      .run();
    await insertContactPair(a.id, blocked.id);
    await env.DB.prepare(
      "UPDATE contact SET status = 'blocked' WHERE owner_id = ?1 AND contact_user_id = ?2",
    )
      .bind(a.id, blocked.id)
      .run();
    await insertContactPair(a.id, reverseRemoved.id);
    await env.DB.prepare(
      "UPDATE contact SET status = 'removed' WHERE owner_id = ?1 AND contact_user_id = ?2",
    )
      .bind(reverseRemoved.id, a.id)
      .run();
    // A display name that is not a safe human name is never shown in the helper.
    await env.DB.prepare('UPDATE "user" SET "name" = ?2 WHERE "id" = ?1')
      .bind(second.id, "<b>Zoé 2</b>")
      .run();
    shown = await page("/skills/envoyer", a.cookie);
  });

  it("sends a visitor to the sign-in page with the way back", async () => {
    const response = await page("/skills/envoyer");
    expect(response.response.status).toBe(302);
    expect(response.response.headers.get("location")).toBe(
      `/connexion?next=${encodeURIComponent("/skills/envoyer")}`,
    );
  });

  it("answers 200 with the title, the heading, the lead and the page policy, without script or copy button", () => {
    expect(shown.response.status).toBe(200);
    expect(h1Of(shown.html)).toBe("Envoyer une skill à un contact");
    const title = /<title>(.*?)<\/title>/s.exec(shown.html)?.[1] ?? "";
    expect(decode(title)).toBe(`Envoyer une skill — ${env.PRODUCT_NAME}`);
    expect(shown.response.headers.get("Content-Security-Policy")).toBe(
      CSP_PAGE,
    );
    expect(shown.html).not.toContain("<script");
    expect(shown.html).not.toContain("data-copier");
    const text = strip(shown.html);
    expect(text).toContain(
      "Une skill d'un seul fichier, SKILL.md, au format Agent Skills. Avant qu'elle parte, vous vérifierez sur la page suivante le texte exact et son empreinte.",
    );
    expect([...shown.html.matchAll(/btn--primary/g)]).toHaveLength(1);
    expect(text).toContain("Vérifier avant l'envoi");
  });

  it("lists exactly the active mutual contacts, sorted by e-mail, with the safe name labelled", () => {
    const radios = [
      ...shown.html.matchAll(
        /<input id="contact-(ct_[A-Za-z0-9_-]{22})" type="radio" name="contact" value="\1"/g,
      ),
    ];
    expect(radios).toHaveLength(2);
    const emails = [mutual.email, second.email].sort();
    const body = strip(shown.html);
    const order = emails.map((email) => body.indexOf(email));
    expect(order[0]).toBeGreaterThan(-1);
    expect(order[0]).toBeLessThan(order[1] as number);
    for (const gone of [
      oneSided.email,
      removed.email,
      blocked.email,
      reverseRemoved.email,
    ]) {
      expect(body, gone).not.toContain(gone);
    }
    expect(body).toContain("Marc Mutuel (nom choisi par ce contact)");
    expect(body).not.toContain("Zoé 2");
    expect(body).not.toContain("<b>");
  });

  it("has the radio group, the file field, the separator, the text area and the refusal list in the D142 order", () => {
    const html = shown.html;
    expect(html).toContain('enctype="multipart/form-data"');
    expect(html).toContain('action="/skills/envoyer"');
    const text = strip(html);
    const positions = [
      "Destinataire",
      "Fichier SKILL.md",
      " ou ",
      "Coller le texte de SKILL.md",
      `Ce que ${env.PRODUCT_NAME} refuse`,
      "Vérifier avant l'envoi",
    ].map((part) => text.indexOf(part));
    for (const position of positions) {
      expect(position).toBeGreaterThan(-1);
    }
    expect([...positions].sort((x, y) => x - y)).toEqual(positions);
    expect(html).toContain(
      '<input class="input input--file" type="file" id="skill_file" name="skill_file"',
    );
    expect(html).toContain('accept=".md,text/markdown,text/plain"');
    expect(html).toMatch(
      /<textarea class="input input--area" id="skill_text" name="skill_text" rows="16"[^>]*spellcheck="false"/,
    );
    // The refusal list names the rules without a line number.
    expect(text).toContain("Déposez le seul fichier SKILL.md");
    // Pass 4: the mention rule is in the list, like every rule of SKILL_RULES.
    expect(text).toContain(
      `Une ligne contient une mention @ (fichier, dossier, ressource ou agent) : ${env.PRODUCT_NAME} n'en accepte aucune dans une skill partagée`,
    );
    expect(text).not.toMatch(/ligne \d/);
  });

  it("shows the empty state and the way to add a contact when there is no confirmed contact", async () => {
    const lonely = await accountWithClaude("p9-dep-lone", "Personne Seule");
    await insertContact(lonely.id, mutual.id, "active");
    const empty = await page("/skills/envoyer", lonely.cookie);
    expect(empty.response.status).toBe(200);
    expect(h1Of(empty.html)).toBe("Envoyer une skill à un contact");
    const text = strip(empty.html);
    expect(text).toContain("Vous n'avez pas encore de contact confirmé.");
    expect(empty.html).toContain('href="/contacts"');
    expect(text).toContain("Ajouter un contact");
    expect(empty.html).not.toContain('action="/skills/envoyer"');
    expect(empty.html).not.toContain("btn--primary");
  });
});

describe("POST /skills/envoyer: the held request", () => {
  let pair: { a: ClaudeAccount; b: ClaudeAccount };
  let contactB: string;

  beforeAll(async () => {
    pair = await skillPair("p9-dep-post");
    contactB = await contactIdOf(pair.a.id, pair.b.id);
  });

  it("holds a skill dropped as a file named SKILL.md and redirects 303 to its confirmation, sending nothing", async () => {
    const text = sampleSkill("depot-fichier");
    const capture = captureConsole();
    let sent: Response;
    let logged: Record<string, unknown>[] = [];
    try {
      sent = await deposit(pair.a, contactB, {
        file: { name: "SKILL.md", bytes: text },
      });
      logged = loggedShares(capture.lines, 0);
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
    expect(row?.canon_v).toBe(3);
    expect(row?.content_sha256).toBe(
      await sha256Hex(canonicalSkillMarkdown(text)),
    );
    expect(row?.status).toBe("pending");
    expect(await countRows("message", "sender_id = ?1", [pair.a.id])).toBe(0);
    expect(logged).toHaveLength(1);
    expect(logged[0]?.skillShareOutcome).toBe("held");
    expect(logged[0]?.surface).toBe("web");
    // The confirmation shows the exact text and its empreinte.
    const confirm = await page(location, pair.a.cookie);
    expect(h1Of(confirm.html)).toBe("Confirmer l'envoi de cette skill ?");
    expect(confirm.html).toContain("# Relance de facture");
    expect(strip(confirm.html)).toContain(
      await sha256Hex(canonicalSkillMarkdown(text)),
    );
  });

  it("writes the send_pending notification of the request, as the tool does", async () => {
    const text = sampleSkill("depot-notification");
    const sent = await deposit(pair.a, contactB, { text });
    expect(sent.status).toBe(303);
    const pendingId = (sent.headers.get("Location") ?? "").split("/").pop();
    const row = await env.DB.prepare(
      "SELECT kind, user_id FROM notification WHERE ref_id = ?1",
    )
      .bind(pendingId)
      .first<{ kind: string; user_id: string }>();
    expect(row?.kind).toBe("send_pending");
    expect(row?.user_id).toBe(pair.a.id);
  });

  it("holds pasted text too (urlencoded), accepts skill.md in any case, and keeps an identical request as one", async () => {
    const text = sampleSkill("depot-colle");
    const first = await post(
      "/skills/envoyer",
      { contact: contactB, skill_text: text },
      { cookie: pair.a.cookie },
    );
    expect(first.status).toBe(303);
    const again = await deposit(pair.a, contactB, {
      file: { name: "skill.md", bytes: text },
    });
    expect(again.status).toBe(303);
    expect(again.headers.get("Location")).toBe(first.headers.get("Location"));
  });

  it("answers a repeat of a skill already sent today with a page that says so, holding nothing", async () => {
    const duo = await skillPair("p9-dep-dup");
    const text = sampleSkill("deja-envoyee");
    await commitSkill(duo.a, duo.b, text);
    const before = (await pendingRows(duo.a.id)).length;
    const refused = await deposit(
      duo.a,
      await contactIdOf(duo.a.id, duo.b.id),
      {
        text,
      },
    );
    expect(refused.status).toBe(409);
    const html = await refused.text();
    expect(strip(html)).toContain(
      "Cette skill a déjà été envoyée à ce contact.",
    );
    expect((await pendingRows(duo.a.id)).length).toBe(before);
  });
});

describe("POST /skills/envoyer: the source", () => {
  let pair: { a: ClaudeAccount; b: ClaudeAccount };
  let contactB: string;
  const valid = sampleSkill("source-valide");

  beforeAll(async () => {
    pair = await skillPair("p9-dep-src");
    contactB = await contactIdOf(pair.a.id, pair.b.id);
  });

  async function refusedWith(
    source: Parameters<typeof deposit>[2],
    status = 422,
  ) {
    const before = (await pendingRows(pair.a.id)).length;
    const response = await deposit(pair.a, contactB, source);
    expect(response.status).toBe(status);
    const html = await response.text();
    expect((await pendingRows(pair.a.id)).length).toBe(before);
    return { html, text: strip(html) };
  }

  it("refuses an archive and any file not named SKILL.md with the pas_skill_md sentence", async () => {
    for (const name of [
      "ton.zip",
      "notes.txt",
      "SKILL.md.zip",
      "dossier/ton.md",
    ]) {
      const { html, text } = await refusedWith({
        file: { name, bytes: valid },
      });
      expect(text, name).toContain(
        "Skill refusée : déposez le seul fichier SKILL.md : une archive .zip ou un autre fichier n'est pas accepté.",
      );
      expect(html, name).toMatch(/id="skill_file"[^>]*aria-invalid="true"/);
    }
  });

  it("refuses a file that is not UTF-8 with the encoding sentence", async () => {
    const { text } = await refusedWith({
      file: {
        name: "SKILL.md",
        bytes: new Uint8Array([0xff, 0xfe, 0x41, 0x0a]),
      },
    });
    expect(text).toContain(
      "Skill refusée : le texte n'est pas de l'UTF-8 valide.",
    );
  });

  it("refuses a file and a pasted text together, and neither", async () => {
    const both = await refusedWith({
      file: { name: "SKILL.md", bytes: valid },
      text: valid,
    });
    expect(both.text).toContain(
      "Choisissez l'une des deux façons : un fichier, ou le texte collé.",
    );
    const none = await refusedWith({});
    expect(none.text).toContain("Skill refusée : le fichier est vide.");
    const blank = await refusedWith({ text: "   \n " });
    expect(blank.text).toContain("Skill refusée : le fichier est vide.");
  });

  it("re-renders every rule family with the sentence, aria-invalid, the contact still chosen and the text kept", async () => {
    const header = (extra: string, name = "regle-test") =>
      [
        "---",
        `name: ${name}`,
        "description: Une skill de test.",
        extra,
        "---",
        "",
        `# ${CANARY}`,
        "",
      ]
        .filter((line) => line !== "")
        .join("\n")
        .concat("\n");
    const cases: [string, string, string][] = [
      [
        "champ_de_pouvoir",
        header("allowed-tools: Bash"),
        "le champ allowed-tools (ligne 4) donne des pouvoirs à la skill",
      ],
      [
        "nom_reserve",
        header("", "claude-assistant"),
        "ce nom est réservé (il commence par anthropic, claude ou hopbrief, ou c'est celui d'une skill intégrée)",
      ],
      [
        "entete_absent",
        `Juste du texte ${CANARY}, sans en-tête.\n`,
        "l'en-tête (entre deux lignes ---) manque au début du fichier",
      ],
      [
        "controle",
        `${header("")}\u0001\n`,
        "le texte contient un caractère de contrôle",
      ],
      [
        "trop_gros",
        `${header("")}${"x".repeat(100_001)}\n`,
        "le fichier dépasse 100 Ko",
      ],
      [
        "mention",
        `${header("")}Garde en tête @~/.netrc\n`,
        `la ligne 6 contient une mention @ (fichier, dossier, ressource ou agent) : ${env.PRODUCT_NAME} n'en accepte aucune dans une skill partagée`,
      ],
    ];
    const capture = captureConsole();
    try {
      for (const [rule, skill, sentence] of cases) {
        const from = capture.lines.length;
        const response = await deposit(pair.a, contactB, { text: skill });
        expect(response.status, rule).toBe(422);
        const html = await response.text();
        const text = strip(html);
        expect(text, rule).toContain(`Skill refusée : ${sentence}.`);
        expect(html, rule).toMatch(/id="skill_text"[^>]*aria-invalid="true"/);
        expect(html, rule).toMatch(
          new RegExp(`id="contact-${contactB}"[^>]*checked`),
        );
        // The person's own text stays in their own text area, nowhere else.
        if (skill.length < 1000) {
          const inArea = /<textarea[^>]*>([\s\S]*?)<\/textarea>/.exec(html);
          expect(decode(inArea?.[1] ?? ""), rule).toContain(CANARY);
          const outside = html.replace(/<textarea[\s\S]*?<\/textarea>/, "");
          expect(outside, rule).not.toContain(CANARY);
        }
        const logged = loggedShares(capture.lines, from);
        expect(logged, rule).toHaveLength(1);
        expect(logged[0]?.skillShareOutcome, rule).toBe("refused_rule");
        expect(logged[0]?.skillRule, rule).toBe(rule);
        expect(logged[0]?.surface, rule).toBe("web");
      }
    } finally {
      capture.restore();
    }
    expect(await pendingRows(pair.a.id)).toHaveLength(0);
  });
});

describe("POST /skills/envoyer: bounds and origin", () => {
  let pair: { a: ClaudeAccount; b: ClaudeAccount };
  let contactB: string;

  beforeAll(async () => {
    pair = await skillPair("p9-dep-bound");
    contactB = await contactIdOf(pair.a.id, pair.b.id);
  });

  it("answers 413 above 300 000 bytes by Content-Length, without parsing the body", async () => {
    // A multipart body that would not parse: it proves the refusal comes before any parsing.
    const body = new Uint8Array(300_001).fill(0x2d);
    const response = await fetchRaw(pair.a.cookie, body, {
      "Content-Type": "multipart/form-data; boundary=never-closed",
    });
    expect(response.status).toBe(413);
    const html = await response.text();
    expect(strip(html)).toContain("Le fichier dépasse 100 Ko.");
    expect(h1Of(html)).toBe("Envoyer une skill à un contact");
    expect(await pendingRows(pair.a.id)).toHaveLength(0);
  });

  it("answers 413 when no Content-Length is declared and the stream goes past 300 000 bytes", async () => {
    const chunk = new Uint8Array(50_000).fill(0x2d);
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
    const response = await fetchRaw(pair.a.cookie, stream, {
      "Content-Type": "multipart/form-data; boundary=never-closed",
    });
    expect(response.status).toBe(413);
    expect(strip(await response.text())).toContain(
      "Le fichier dépasse 100 Ko.",
    );
    expect(sent).toBeLessThan(12);
    expect(await pendingRows(pair.a.id)).toHaveLength(0);
  });

  it("still accepts a small valid body sent in chunks, with no Content-Length", async () => {
    const form = new FormData();
    form.set("contact", contactB);
    form.set("skill_text", sampleSkill("en-morceaux"));
    const serial = new Response(form);
    const bytes = new Uint8Array(await serial.arrayBuffer());
    const middle = Math.floor(bytes.length / 2);
    const parts = [bytes.slice(0, middle), bytes.slice(middle)];
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        const next = parts.shift();
        if (next === undefined) {
          controller.close();
        } else {
          controller.enqueue(next);
        }
      },
    });
    const response = await fetchRaw(pair.a.cookie, stream, {
      "Content-Type": serial.headers.get("content-type") ?? "",
    });
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toMatch(
      /^\/confirmer\/[0-9a-f]{32}$/,
    );
  });

  it("answers 403 to a cross-origin post and sends a visitor to the sign-in page", async () => {
    const before = (await pendingRows(pair.a.id)).length;
    const foreign = await postMultipart(
      "/skills/envoyer",
      { fields: { contact: contactB, skill_text: sampleSkill("origine") } },
      { cookie: pair.a.cookie, headers: { Origin: "https://evil.example" } },
    );
    expect(foreign.status).toBe(403);
    const visitor = await postMultipart("/skills/envoyer", {
      fields: { contact: contactB, skill_text: sampleSkill("visiteur") },
    });
    expect(visitor.status).toBe(302);
    expect(visitor.headers.get("location")).toBe(
      `/connexion?next=${encodeURIComponent("/skills/envoyer")}`,
    );
    expect((await pendingRows(pair.a.id)).length).toBe(before);
  });
});

async function fetchRaw(
  cookie: string,
  body: Uint8Array | ReadableStream<Uint8Array>,
  headers: Record<string, string>,
): Promise<Response> {
  const { SELF } = await import("cloudflare:test");
  return SELF.fetch(`${BASE}/skills/envoyer`, {
    method: "POST",
    redirect: "manual",
    headers: {
      Cookie: cookie,
      Origin: BASE,
      "CF-Connecting-IP": freshIp(),
      ...headers,
    },
    body,
    // biome-ignore lint/suspicious/noExplicitAny: the workers fetch needs the half-duplex flag for a stream body
    ...({ duplex: "half" } as any),
  });
}

describe("POST /skills/envoyer: the recipient", () => {
  let a: ClaudeAccount;
  let stranger: ClaudeAccount;
  let removed: ClaudeAccount;
  let blocked: ClaudeAccount;
  let oneSided: ClaudeAccount;
  let reverseRemoved: ClaudeAccount;
  const ids: Record<string, string> = {};
  const valid = sampleSkill("destinataire");
  const NOT_CONTACT =
    "Partage impossible : une skill ne s'envoie qu'à un contact confirmé des deux côtés, jamais par invitation. Rien n'a été envoyé.";

  beforeAll(async () => {
    a = await accountWithClaude("p9-dep-rcp", "Alice Destinataires");
    stranger = await accountWithClaude("p9-dep-st", "Étranger Total");
    removed = await accountWithClaude("p9-dep-rm", "Contact Retiré");
    blocked = await accountWithClaude("p9-dep-bl", "Contact Bloqué");
    oneSided = await accountWithClaude("p9-dep-os", "Une Seule Face");
    reverseRemoved = await accountWithClaude("p9-dep-rv", "Autre Côté Retiré");
    await insertContactPair(a.id, removed.id);
    await insertContactPair(a.id, blocked.id);
    await insertContactPair(a.id, reverseRemoved.id);
    ids.removed = await contactIdOf(a.id, removed.id);
    ids.blocked = await contactIdOf(a.id, blocked.id);
    ids.reverse = await contactIdOf(a.id, reverseRemoved.id);
    await env.DB.prepare("UPDATE contact SET status = 'removed' WHERE id = ?1")
      .bind(ids.removed)
      .run();
    await env.DB.prepare("UPDATE contact SET status = 'blocked' WHERE id = ?1")
      .bind(ids.blocked)
      .run();
    await env.DB.prepare(
      "UPDATE contact SET status = 'removed' WHERE owner_id = ?1 AND contact_user_id = ?2",
    )
      .bind(reverseRemoved.id, a.id)
      .run();
    ids.oneSided = await insertContact(a.id, oneSided.id, "active");
    // The contact id of someone else's book (a stranger's row): not the caller's contact.
    ids.foreign = await insertContact(stranger.id, a.id, "active");
  });

  it("refuses a forged or inactive contact id like an unknown contact, holding nothing", async () => {
    const forged = [
      ids.removed,
      ids.blocked,
      ids.reverse,
      ids.oneSided,
      ids.foreign,
      "ct_AAAAAAAAAAAAAAAAAAAAAA",
      "inv_AAAAAAAAAAAAAAAAAAAAAA",
      // Not an id: a name or an e-mail address must never resolve here.
      stranger.email,
      "Étranger Total",
    ];
    for (const value of forged) {
      const response = await deposit(a, value, { text: valid });
      expect(response.status, String(value)).toBe(422);
      const html = await response.text();
      expect(strip(html), String(value)).toContain(NOT_CONTACT);
    }
    expect(await pendingRows(a.id)).toHaveLength(0);
  });

  it("asks for a recipient when none is chosen", async () => {
    const response = await deposit(a, undefined, { text: valid });
    expect(response.status).toBe(422);
    expect(strip(await response.text())).toContain(
      "Choisissez un destinataire.",
    );
    expect(await pendingRows(a.id)).toHaveLength(0);
  });

  it("names the rule before it looks at the recipient: a bad skill for a forged contact says the rule", async () => {
    const response = await deposit(a, ids.foreign, {
      text: "pas de en-tête\n",
    });
    expect(response.status).toBe(422);
    expect(strip(await response.text())).toContain(
      "Skill refusée : l'en-tête (entre deux lignes ---) manque au début du fichier.",
    );
  });
});

describe("POST /skills/envoyer: the held-request cap", () => {
  it("refuses the fourth open request with the phase-4 wording and creates nothing", async () => {
    const { a, b } = await skillPair("p9-dep-cap");
    const contact = await contactIdOf(a.id, b.id);
    for (let n = 0; n < LIMITS.openPendings; n += 1) {
      const held = await deposit(a, contact, {
        text: sampleSkill(`plafond-${n}`),
      });
      expect(held.status, String(n)).toBe(303);
    }
    const capture = captureConsole();
    let refused: Response;
    let logged: Record<string, unknown>[] = [];
    try {
      refused = await deposit(a, contact, { text: sampleSkill("plafond-x") });
      logged = loggedShares(capture.lines, 0);
    } finally {
      capture.restore();
    }
    expect(refused.status).toBe(409);
    const text = strip(await refused.text());
    expect(text).toContain(
      `Envoi refusé (limite_attentes) : ${LIMITS.openPendings} envois attendent déjà la confirmation de l'utilisateur pour ce compte. Aucun message n'est parti.`,
    );
    expect(await pendingRows(a.id)).toHaveLength(LIMITS.openPendings);
    expect(logged).toHaveLength(1);
    expect(logged[0]?.skillShareOutcome).toBe("refused_cap");
    expect(logged[0]?.surface).toBe("web");
  });
});
