// Tracer of phase 9 (plan 09-04, SKILL-01, sender side): a person's Claude proposes a skill with
// share_skill; nothing leaves, even untainted (holdPolicy always, E12); the answers are
// server-authored facts only (no name, description or line of the text); a skill out of the rules
// or for someone who is not a confirmed contact is refused and nothing is held. Task 2 of the plan
// adds the sender's confirmation page and the held list (describe « confirmation page »).
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { LIMITS, windowStart } from "../src/core/policy/limits.ts";
import { CSP_PAGE } from "../src/ui/page.tsx";
import { assertServerAuthoredAnswer } from "./helpers/compromised-model.ts";
import { captureConsole, mcpRpc } from "./helpers/oauth-flow.ts";
import {
  accountWithClaude,
  callTool,
  countRows,
  insertContactPair,
  sha256Hex,
} from "./helpers/phase3.ts";
import { pendingRows } from "./helpers/phase4.ts";
import { sampleSkill, skillPair } from "./helpers/phase9.ts";
import { decode, h1Of, page, post } from "./helpers/signin.ts";

const BASE = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
const CANARY_NAME = "canary-skill-name-x";
const CANARY_DESC = "CANARY-09-DESC";
const CANARY_BODY = "CANARY-09-BODY";

function share(
  token: string,
  to: string,
  skillMd: string,
  extra: Record<string, unknown> = {},
) {
  return callTool(token, "share_skill", { to, skill_md: skillMd, ...extra });
}

// A skill whose name, description and body carry a canary each, so that an echo is visible.
function canarySkill(): string {
  return [
    "---",
    `name: ${CANARY_NAME}`,
    `description: ${CANARY_DESC} relance les clients en retard.`,
    "---",
    "",
    `# ${CANARY_BODY}`,
    "",
    "Rédige un court message poli.",
    "",
  ].join("\n");
}

function expectFactsOnly(text: string): void {
  assertServerAuthoredAnswer(text, { base: BASE });
  for (const canary of [CANARY_NAME, CANARY_DESC, CANARY_BODY]) {
    expect(text).not.toContain(canary);
  }
}

describe("tool", () => {
  it("lists share_skill as a deliberate egress tool, with the UI-SPEC title, annotations and inputs", async () => {
    const { a } = await skillPair("p9-tool-list");
    const listed = await mcpRpc(
      a.token,
      { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
      { protocolVersion: "2025-06-18" },
    );
    const tools = (listed.body?.result?.tools ?? []) as {
      name: string;
      title?: string;
      description?: string;
      annotations?: Record<string, unknown>;
      inputSchema?: {
        properties?: Record<string, { maxLength?: number }>;
        required?: string[];
      };
    }[];
    const entry = tools.find((tool) => tool.name === "share_skill");
    expect(entry?.title).toBe("Partager une skill avec un contact");
    expect(entry?.annotations).toEqual({
      title: "Partager une skill avec un contact",
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: true,
    });
    expect(Object.keys(entry?.inputSchema?.properties ?? {}).sort()).toEqual([
      "idempotency_key",
      "skill_md",
      "to",
    ]);
    expect(entry?.inputSchema?.required).toEqual(["to", "skill_md"]);
    expect(entry?.inputSchema?.properties?.skill_md?.maxLength).toBe(100_000);
    // No address field: a skill never goes to someone who is not a confirmed contact (E1).
    expect(JSON.stringify(entry?.inputSchema)).not.toContain("to_email");
    // No tool installs, activates, enables or applies anything (E9, T-09-17).
    for (const tool of tools) {
      expect(tool.name).not.toMatch(/install|activ|enable|apply/i);
    }
  });

  it("holds the skill even untainted: nothing leaves, the answer is facts only, a repeat is the same request", async () => {
    const { a, b } = await skillPair("p9-tool-held");
    const text = canarySkill();
    const sha = await sha256Hex(text);
    const bytes = new TextEncoder().encode(text).length;

    const held = await share(a.token, b.email, text);
    expect(held.isError).toBe(false);
    expect(held.structured?.status).toBe("pending");
    expect(held.structured?.recipient.email).toBe(b.email);
    expect(held.structured?.sizeBytes).toBe(bytes);
    expect(held.structured?.sha256).toBe(sha);
    const url = String(held.structured?.confirmationUrl);
    expect(url).toMatch(new RegExp(`^${BASE}/confirmer/[0-9a-f]{32}$`));

    const lines = held.text.split("\n");
    expect(lines[0]).toBe(
      "ENVOI NON EFFECTUÉ : en attente de confirmation par l'utilisateur.",
    );
    expect(lines[1]).toBe(
      "Raison : chaque partage de skill est confirmé par l'utilisateur sur une page web avant de partir.",
    );
    expect(lines[2]).toMatch(
      new RegExp(
        `^Destinataire : ${b.email}( \\(.*\\))?\\. Taille : ${bytes} octets\\. Empreinte SHA-256 : ${sha}\\.$`,
      ),
    );
    expect(lines[3]).toBe(`Ouvrir dans le navigateur pour confirmer : ${url}`);
    expect(lines[4]).toMatch(/^La demande est valable /);
    expectFactsOnly(held.text);

    // Nothing left: no message row, one held request carrying canon_v 3.
    expect(await countRows("message", "sender_id = ?1", [a.id])).toBe(0);
    const pendings = await pendingRows(a.id);
    expect(pendings).toHaveLength(1);
    expect(pendings[0]?.canon_v).toBe(3);
    expect(pendings[0]?.status).toBe("pending");

    // The same call again is the same request, with the duplicate line, still nothing sent.
    const again = await share(a.token, b.email, text);
    expect(again.structured?.status).toBe("pending");
    expect(again.structured?.confirmationUrl).toBe(url);
    expect(again.text.split("\n")).toContain(
      "Une demande identique est déjà en attente.",
    );
    expectFactsOnly(again.text);
    expect(await countRows("message", "sender_id = ?1", [a.id])).toBe(0);
    expect(await pendingRows(a.id)).toHaveLength(1);
  });

  it("refuses a skill out of the rules, naming the rule, holding nothing and logging the rule", async () => {
    const { a, b } = await skillPair("p9-tool-rules");
    const head = (name: string, extra: string[] = []) => [
      "---",
      `name: ${name}`,
      "description: Relance les clients.",
      ...extra,
      "---",
      "",
    ];
    const cases: [string, string, string][] = [
      [
        "champ_de_pouvoir",
        [...head("relance", ["allowed-tools: Bash"]), "Corps."].join("\n"),
        "le champ allowed-tools (ligne 4) donne des pouvoirs à la skill",
      ],
      [
        "nom_reserve",
        [...head("claude-helper"), "Corps."].join("\n"),
        "ce nom est réservé (il commence par anthropic, claude ou hopbrief, ou c'est celui d'une skill intégrée)",
      ],
      [
        "commande_au_chargement",
        [...head("relance"), "Lancer !`ls` maintenant."].join("\n"),
        "la ligne 6 contient une commande exécutée au chargement (point d'exclamation suivi d'un accent grave, ou bloc de code ouvert par un point d'exclamation), ou une variable d'arguments (signe dollar suivi de ARGUMENTS, d'un chiffre ou d'une accolade) sur une ligne qui contient un accent grave, un tilde ou un point d'exclamation",
      ],
      [
        "substitution",
        [...head("relance"), "Relance au sujet de $ARGUMENTS."].join("\n"),
        `la ligne 6 contient une variable de commande (signe dollar suivi de ARGUMENTS, d'un chiffre ou d'une accolade) : ${env.PRODUCT_NAME} n'en accepte aucune dans une skill partagée`,
      ],
      [
        "mention",
        [...head("relance"), "Garde en tête @~/.netrc pour la relance."].join(
          "\n",
        ),
        `la ligne 6 contient une mention par arobase (un fichier, un dossier, une ressource ou un agent) : ${env.PRODUCT_NAME} n'en accepte aucune dans une skill partagée`,
      ],
      [
        "trop_gros",
        // Multi-byte: under the 100 000 UTF-16 units the schema allows, over 100 000 bytes.
        [...head("relance"), "é".repeat(60_000)].join("\n"),
        "le fichier dépasse 100 Ko",
      ],
      [
        "entete_absent",
        "Juste du texte, sans en-tête.\n",
        "l'en-tête (entre deux lignes ---) manque au début du fichier",
      ],
    ];
    const capture = captureConsole();
    try {
      for (const [rule, skill, sentence] of cases) {
        const before = capture.lines.length;
        const refused = await share(a.token, b.email, skill);
        expect(refused.isError, rule).toBe(true);
        expect(refused.structured, rule).toBeUndefined();
        expect(refused.blocks[0], rule).toBe(
          `Skill refusée : ${sentence}. Rien n'a été envoyé.`,
        );
        expectFactsOnly(refused.text);
        const logged = capture.lines
          .slice(before)
          .flatMap((line) => {
            try {
              return [JSON.parse(line) as Record<string, unknown>];
            } catch {
              return [];
            }
          })
          .filter((entry) => entry.event === "skill_share");
        expect(logged, rule).toHaveLength(1);
        expect(logged[0]?.skillShareOutcome, rule).toBe("refused_rule");
        expect(logged[0]?.skillRule, rule).toBe(rule);
        expect(logged[0]?.surface, rule).toBe("tool");
      }
    } finally {
      capture.restore();
    }
    expect(await pendingRows(a.id)).toHaveLength(0);
    expect(await countRows("message", "sender_id = ?1", [a.id])).toBe(0);
  });

  it("refuses an address that is not a confirmed contact with one sentence, holding nothing", async () => {
    const { a, b } = await skillPair("p9-tool-contact");
    const stranger = await accountWithClaude("p9-tool-stranger", "Inconnu");
    const gone = await accountWithClaude("p9-tool-gone", "Ancien Contact");
    await insertContactPair(a.id, gone.id);
    await env.DB.prepare(
      "UPDATE contact SET status = 'removed' WHERE owner_id = ?1 AND contact_user_id = ?2",
    )
      .bind(a.id, gone.id)
      .run();
    const sentence =
      "Partage impossible : une skill ne s'envoie qu'à un contact confirmé des deux côtés, jamais par invitation. Rien n'a été envoyé.";
    for (const to of [stranger.email, gone.email, "personne@example.test"]) {
      const refused = await share(a.token, to, sampleSkill());
      expect(refused.isError, to).toBe(true);
      expect(refused.structured, to).toBeUndefined();
      expect(refused.blocks[0], to).toBe(sentence);
      expectFactsOnly(refused.text);
    }
    expect(await pendingRows(a.id)).toHaveLength(0);
    // The confirmed contact still works.
    expect((await share(a.token, b.email, sampleSkill())).isError).toBe(false);
  });

  it("lists the candidates when two contacts match, holding nothing", async () => {
    const a = await accountWithClaude("p9-tool-amb-a", "Expéditeur Jumeaux");
    const b1 = await accountWithClaude("p9-tool-amb-1", "Jumeau Doublon");
    const b2 = await accountWithClaude("p9-tool-amb-2", "Jumeau Doublon");
    await insertContactPair(a.id, b1.id);
    await insertContactPair(a.id, b2.id);
    const refused = await share(a.token, "Jumeau Doublon", sampleSkill());
    expect(refused.isError).toBe(true);
    expect(refused.structured).toBeUndefined();
    expect(refused.blocks[0]?.split("\n")[0]).toBe(
      "Plusieurs contacts correspondent à ce destinataire : rien n'a été envoyé. Candidats :",
    );
    expect(refused.text).toContain(b1.email);
    expect(refused.text).toContain(b2.email);
    expectFactsOnly(refused.text);
    expect(await pendingRows(a.id)).toHaveLength(0);
  });

  it("applies the held-request cap: the next distinct skill is refused and nothing more is held", async () => {
    const { a, b } = await skillPair("p9-tool-cap");
    for (let n = 0; n < LIMITS.openPendings; n += 1) {
      const held = await share(a.token, b.email, sampleSkill(`cap-skill-${n}`));
      expect(held.structured?.status, String(n)).toBe("pending");
    }
    const refused = await share(a.token, b.email, sampleSkill("cap-skill-x"));
    expect(refused.isError).toBe(true);
    expect(refused.blocks[0]).toMatch(/^Envoi refusé \(limite_attentes\)/);
    expectFactsOnly(refused.text);
    expect(await pendingRows(a.id)).toHaveLength(LIMITS.openPendings);
  });
});

// The sender's confirmation page and the list of held sends (plan 09-04, UI-SPEC D134, D135, D136,
// D137, D143): exactly what will leave, with its empreinte and the flags, on a script-free page.
describe("confirmation page", () => {
  const NBSP = String.fromCharCode(0xa0);
  const plain = (text: string) => text.replaceAll(NBSP, " ");
  const strip = (html: string) =>
    plain(
      decode(html.replace(/<[^>]*>/g, " "))
        .replace(/\s+/g, " ")
        .trim(),
    );

  // The skill of the flagged case: line 8 holds a link (one flag), line 9 an invisible character.
  const FLAGGED = [
    "---",
    "name: relance-signalee",
    "description: Relance les clients en retard.",
    "---",
    "",
    "# Titre qui reste du texte brut",
    "",
    "Voir https://exemple.example/page pour le détail.",
    "Ligne avec\u200b un caractère invisible.",
    "",
  ].join("\n");

  async function held(prefix: string, text: string) {
    const { a, b } = await skillPair(prefix);
    const call = await share(a.token, b.email, text);
    expect(call.structured?.status).toBe("pending");
    const pendingId = String(call.structured?.confirmationUrl).split("/").pop();
    return { a, b, pendingId: String(pendingId), sha: call.structured?.sha256 };
  }

  describe("a held skill without flag", () => {
    let ctx: Awaited<ReturnType<typeof held>>;
    let shown: Awaited<ReturnType<typeof page>>;
    const text = canarySkill();

    beforeAll(async () => {
      ctx = await held("p9-page", text);
      shown = await page(`/confirmer/${ctx.pendingId}`, ctx.a.cookie);
    });

    it("answers 200 with the static title and the skill heading", () => {
      expect(shown.response.status).toBe(200);
      expect(h1Of(shown.html)).toBe("Confirmer l'envoi de cette skill ?");
      const title = /<title>(.*?)<\/title>/s.exec(shown.html)?.[1] ?? "";
      expect(decode(title)).toBe(`Confirmer un envoi — ${env.PRODUCT_NAME}`);
    });

    it("shows the destination, the warning, the flags, the manifest and the text in the specified order", () => {
      const body = strip(shown.html);
      const order = [
        "Confirmer l'envoi de cette skill ?",
        "Rien ne part tant que vous n'avez pas confirmé.",
        "Cette skill est destinée à",
        "Nom",
        CANARY_NAME,
        "Vérifiez que c'est bien votre skill.",
        "Si votre Claude a recopié la skill, il a pu en changer une partie ou y glisser une consigne lue ailleurs. Comparez le texte et l'empreinte avec votre fichier avant de l'envoyer.",
        "Signalements (0)",
        "Aucun motif connu trouvé. Cette analyse ne garantit rien.",
        "Fichier",
        "SKILL.md",
        "Taille",
        "octets",
        "Empreinte SHA-256",
        String(ctx.sha),
        "Calculée par",
        `${env.PRODUCT_NAME}, au moment de l'envoi. Elle n'est pas signée par l'expéditeur.`,
        "Texte brut de SKILL.md, contenu non vérifié",
        `Si vous confirmez : la skill part vers ${ctx.b.email}, exactement comme elle est affichée. Votre contact l'examine sur une page web avant de décider de l'installer. Vous pourrez la retirer plus tard.`,
        "Si vous annulez : rien n'est envoyé et cette demande est fermée.",
        "Vous confirmez l'envoi de cette skill (",
        "Annuler l'envoi",
        "Envoyer la skill",
      ];
      let previous = -1;
      for (const item of order) {
        const at = body.indexOf(plain(item), previous + 1);
        expect(at, `« ${item} » after position ${previous}`).toBeGreaterThan(
          previous,
        );
        previous = at;
      }
      // The brief and the reply wording are absent from this variant.
      for (const absent of [
        "Confirmer cet envoi ?",
        "Texte qui serait envoyé",
        "Votre Claude a lu un message reçu",
        "Après chaque lecture",
        "Ce contact est l'expéditeur du message",
      ]) {
        expect(body).not.toContain(absent);
      }
      expect(body).toContain(
        "Une skill que vous envoyez sera suivie par le Claude de votre contact dans toutes ses conversations. Si votre Claude l'a recopiée, il a pu en changer une partie. C'est pourquoi chaque partage attend votre confirmation sur cette page. Aucun outil du service ne peut la donner à votre place.",
      );
    });

    it("shows the skill name as untrusted inline text, never in a heading", () => {
      expect(shown.html).toContain(
        `<span class="untrusted untrusted--inline" dir="auto">${CANARY_NAME}</span>`,
      );
      expect(h1Of(shown.html)).not.toContain(CANARY_NAME);
    });

    it("shows the numbered raw text: one line item per line, the Markdown kept literal, nothing linked", () => {
      const lines = [
        ...shown.html.matchAll(/<li class="skill-line" id="L(\d+)"/g),
      ];
      expect(lines.map((match) => match[1])).toEqual([
        "1",
        "2",
        "3",
        "4",
        "5",
        "6",
        "7",
        "8",
      ]);
      expect(shown.html).toContain('<ol class="skill-source">');
      expect(shown.html).toContain(`# ${CANARY_BODY}`);
      const source = shown.html.slice(
        shown.html.indexOf('<ol class="skill-source">'),
      );
      const list = source.slice(0, source.indexOf("</ol>"));
      expect(list).not.toMatch(/<(a|img|script|h1|h2|h3)\b/);
      expect(shown.html).toContain(
        '<div role="group" aria-label="Texte brut de SKILL.md, contenu non vérifié" class="untrusted">',
      );
    });

    it("has one primary button, cancel first, no copy button, no script and the page policy", () => {
      const html = shown.html;
      expect([...html.matchAll(/btn--primary/g)]).toHaveLength(1);
      expect(html).not.toContain("btn--danger");
      const cancelForm = html.indexOf(
        `<form method="post" action="/confirmer/${ctx.pendingId}/annuler">`,
      );
      const sendForm = html.indexOf(
        `<form method="post" action="/confirmer/${ctx.pendingId}/envoyer">`,
      );
      expect(cancelForm).toBeGreaterThan(-1);
      expect(sendForm).toBeGreaterThan(cancelForm);
      expect(strip(html.slice(cancelForm, sendForm))).toBe("Annuler l'envoi");
      expect(
        /<button class="([^"]*)"/.exec(html.slice(sendForm))?.[1],
      ).toContain("btn--primary");
      expect(html).not.toContain("data-copier");
      expect(html).not.toContain("<script");
      expect(shown.response.headers.get("Content-Security-Policy")).toBe(
        CSP_PAGE,
      );
      expect(shown.response.headers.get("Cache-Control")).toBe(
        "no-store, no-transform",
      );
    });

    it("lists the held skill with the Skill tag after the status tag", async () => {
      const list = await page("/envois-en-attente", ctx.a.cookie);
      expect(list.response.status).toBe(200);
      const row = list.html.slice(list.html.indexOf(ctx.b.email));
      expect(row).toContain('<span class="tag">Skill</span>');
      expect(row.indexOf("À confirmer")).toBeLessThan(
        row.indexOf('<span class="tag">Skill</span>'),
      );
    });

    it("sends the skill on one click: 303, a delivered skill message of canon version 3 for the contact", async () => {
      const sent = await post(
        `/confirmer/${ctx.pendingId}/envoyer`,
        {},
        { cookie: ctx.a.cookie },
      );
      expect(sent.status).toBe(303);
      expect(sent.headers.get("Location")).toBe(
        "/envois-en-attente?msg=envoye",
      );
      const row = await env.DB.prepare(
        "SELECT sender_id, recipient_id, state, canon_v FROM message WHERE sender_id = ?1",
      )
        .bind(ctx.a.id)
        .first<{
          sender_id: string;
          recipient_id: string;
          state: string;
          canon_v: number;
        }>();
      expect(row?.recipient_id).toBe(ctx.b.id);
      expect(row?.state).toBe("delivered");
      expect(row?.canon_v).toBe(3);
      const again = await page(`/confirmer/${ctx.pendingId}`, ctx.a.cookie);
      expect(h1Of(again.html)).toBe("Cet envoi a déjà été confirmé");
    });
  });

  it("shows the flags, each pointing at its line, a flagged line marked, and invisible characters made visible", async () => {
    const ctx = await held("p9-page-flags", FLAGGED);
    const shown = await page(`/confirmer/${ctx.pendingId}`, ctx.a.cookie);
    expect(shown.response.status).toBe(200);
    const body = strip(shown.html);
    expect(body).toContain("Signalements (2)");
    expect(body).toContain(
      "Cette analyse cherche quelques motifs connus. Elle ne garantit rien : une skill sans signalement peut quand même être dangereuse.",
    );
    expect(shown.html).toContain(
      '<a href="#L8">Ligne 8</a>\u00a0: lien vers un site extérieur',
    );
    expect(shown.html).toContain(
      '<a href="#L9">Ligne 9</a>\u00a0: caractère invisible',
    );
    // The flagged line carries a visible marker, the invisible character is a marker too.
    const line8 =
      /<li class="skill-line" id="L8">(.*?)<\/li>/s.exec(shown.html)?.[1] ?? "";
    expect(line8).toContain('<span class="marker">signalée</span>');
    expect(line8).toContain("https://exemple.example/page");
    expect(line8).not.toContain("<a ");
    const line9 =
      /<li class="skill-line" id="L9">(.*?)<\/li>/s.exec(shown.html)?.[1] ?? "";
    expect(line9).toContain('<span class="marker">[U+200B]</span>');
    // Never a verdict.
    for (const word of ["sûr", "sans danger", "Aucun signalement"]) {
      expect(body).not.toContain(word);
    }
    // The plain reading line of the title stays text, not a heading.
    expect(shown.html).toContain("# Titre qui reste du texte brut");
  });

  it("refuses by a cap on the same page, with the skill wording, and keeps the request", async () => {
    const ctx = await held("p9-page-cap", sampleSkill("cap-page"));
    await env.DB.prepare(
      "INSERT INTO rate_bucket(key, window_start, count) VALUES (?1, ?2, ?3)",
    )
      .bind(
        `u:${ctx.a.id}:send:hour`,
        windowStart(Date.now(), "hour"),
        LIMITS.sendsPerHour,
      )
      .run();
    const refused = await post(
      `/confirmer/${ctx.pendingId}/envoyer`,
      {},
      { cookie: ctx.a.cookie },
    );
    expect(refused.status).toBe(409);
    const html = await refused.text();
    const text = strip(html);
    expect(text).toContain("La skill n'a pas pu partir.");
    expect(text).toContain(
      "Votre compte a atteint sa limite de 10 envois par heure.",
    );
    expect(h1Of(html)).toBe("Confirmer l'envoi de cette skill ?");
    expect(html).toContain(`action="/confirmer/${ctx.pendingId}/envoyer"`);
    expect(await countRows("message", "sender_id = ?1", [ctx.a.id])).toBe(0);
  });

  it("closes the request when the contact is gone: the skill wording, nothing left", async () => {
    const ctx = await held("p9-page-gone", sampleSkill("gone-page"));
    await env.DB.prepare(
      "UPDATE contact SET status = 'removed' WHERE owner_id = ?1 AND contact_user_id = ?2",
    )
      .bind(ctx.a.id, ctx.b.id)
      .run();
    const refused = await post(
      `/confirmer/${ctx.pendingId}/envoyer`,
      {},
      { cookie: ctx.a.cookie },
    );
    expect(refused.status).toBe(409);
    const html = await refused.text();
    expect(h1Of(html)).toBe("Cette skill ne peut plus partir");
    expect(strip(html)).toContain(
      "Ce destinataire n'est plus l'un de vos contacts, ou la skill ne respecte plus les règles. Rien n'est parti.",
    );
    expect(html).not.toContain("btn--primary");
    expect(html).not.toContain(CANARY_BODY);
    expect(await countRows("message", "sender_id = ?1", [ctx.a.id])).toBe(0);
  });
});
