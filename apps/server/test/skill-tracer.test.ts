// Tracer of phase 9 (plan 09-04, SKILL-01, sender side): a person's Claude proposes a skill with
// share_skill; nothing leaves, even untainted (holdPolicy always, E12); the answers are
// server-authored facts only (no name, description or line of the text); a skill out of the rules
// or for someone who is not a confirmed contact is refused and nothing is held. Task 2 of the plan
// adds the sender's confirmation page and the held list (describe « confirmation page »).
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { LIMITS } from "../src/core/policy/limits.ts";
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
        "la ligne 6 contient une commande exécutée au chargement (point d'exclamation suivi d'un accent grave, ou bloc de code ouvert par un point d'exclamation)",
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
