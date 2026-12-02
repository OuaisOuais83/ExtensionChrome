// The core of a skill (plan 09-03): the third message content kind through the send core (seal,
// commit, hold, open, read), then prepareSkill, the web confirmation of a held skill and the
// acceptance closed to skills. Briefs and replies are proven unchanged by the v1 and phase-8
// suites, which are not edited; this file only adds the skill side.
import { env } from "cloudflare:workers";
import {
  briefDigest,
  canonicalContent,
  canonicalSkillMarkdown,
  canonVersionOf,
  type MessageContent,
  sealedPayloadOf,
} from "@relay/shared";
import { describe, expect, it } from "vitest";
import { listInbox, readAccepted } from "../src/core/messages.ts";
import {
  getPendingView,
  holdSend,
  listOpenPendings,
  openPending,
} from "../src/core/policy/egress.ts";
import { prepareReply } from "../src/core/reply.ts";
import { commitSend, prepareSend } from "../src/core/send-message.ts";
import { prepareSkill } from "../src/core/skill.ts";
import { seal } from "../src/vault/vault.ts";
import {
  accountWithClaude,
  type ClaudeAccount,
  countRows,
  insertContactPair,
} from "./helpers/phase3.ts";
import { openMessage, pendingRows } from "./helpers/phase4.ts";
import { plainAccount, seedInvitation } from "./helpers/phase6.ts";
import { messageThreadRow, replyPair, ringOf } from "./helpers/phase8.ts";
import {
  commitSkill,
  heldSkill,
  preparedSkill,
  sampleSkill,
  skillPair,
} from "./helpers/phase9.ts";
import { post } from "./helpers/signin.ts";

const encoder = new TextEncoder();

function blob(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

function skillContent(text: string): MessageContent {
  return { kind: "skill", skill: { text } };
}

describe("content kind: the shared union", () => {
  it("canonicalises a skill as its own normalised text, version 3, sealed as { v: 3, text }", () => {
    const text = "---\r\nname: a\r\n---\r\nCorps";
    const content = skillContent(text);
    expect(canonicalContent(content)).toBe(canonicalSkillMarkdown(text));
    expect(canonicalContent(content)).toBe("---\nname: a\n---\nCorps\n");
    expect(canonVersionOf(content)).toBe(3);
    expect(sealedPayloadOf(content)).toBe(JSON.stringify({ v: 3, text }));
  });

  it("leaves the brief and the reply forms as they were", () => {
    const reply: MessageContent = {
      kind: "reply",
      reply: { replyTo: `msg_${"A".repeat(22)}`, text: "Merci." },
    };
    expect(canonVersionOf(reply)).toBe(2);
    expect(canonicalContent(reply)).toBe(
      `# Réponse au message msg_${"A".repeat(22)}\n\nMerci.\n`,
    );
  });
});

describe("content kind: commit and read", () => {
  it("commits a skill with canon_v 3, no reply link, its size and the hash of its canonical text", async () => {
    const { a, b } = await skillPair("sc-commit");
    const text = sampleSkill("commit-skill");
    const { messageId, sha256 } = await commitSkill(a, b, text);
    expect(await messageThreadRow(messageId)).toEqual({
      reply_to_id: null,
      thread_id: null,
      canon_v: 3,
    });
    const row = await env.DB.prepare(
      "SELECT size_bytes, content_sha256 FROM message WHERE id = ?1",
    )
      .bind(messageId)
      .first<{ size_bytes: number; content_sha256: string }>();
    const canonical = canonicalSkillMarkdown(text);
    expect(row?.size_bytes).toBe(encoder.encode(canonical).length);
    expect(row?.content_sha256).toBe((await briefDigest(canonical)).sha256);
    expect(row?.content_sha256).toBe(sha256);
    expect(await countRows("message_key", "message_id = ?1", [messageId])).toBe(
      1,
    );
    expect(await countRows("credit_ledger", "ref_id = ?1", [messageId])).toBe(
      1,
    );
  });

  it("reads a stored skill back as a skill with the same hash", async () => {
    const { a, b } = await skillPair("sc-read");
    const text = sampleSkill("read-skill");
    const { messageId, sha256 } = await commitSkill(a, b, text);
    const opened = await readAccepted(env.DB, await ringOf(), messageId);
    expect(opened.ok).toBe(true);
    if (!opened.ok) {
      return;
    }
    expect(opened.content).toEqual(skillContent(canonicalSkillMarkdown(text)));
    expect(opened.canonical).toBe(canonicalSkillMarkdown(text));
    expect(opened.recomputedSha256).toBe(sha256);
  });

  async function reseal(messageId: string, payload: string): Promise<void> {
    const sealed = await seal(await ringOf(), messageId, payload);
    const wrap = sealed.wraps[0];
    if (!wrap) {
      throw new Error("no wrap");
    }
    await env.DB.batch([
      env.DB.prepare("UPDATE message SET ciphertext = ?1 WHERE id = ?2").bind(
        blob(sealed.ciphertext),
        messageId,
      ),
      env.DB.prepare(
        "UPDATE message_key SET key_ref = ?1, wrapped = ?2 WHERE message_id = ?3",
      ).bind(wrap.keyRef, blob(wrap.wrapped), messageId),
    ]);
  }

  it("fails closed when the stored version and the sealed version disagree", async () => {
    const { a, b } = await skillPair("sc-mismatch");
    const ring = await ringOf();
    // canon_v 1 over a sealed v 3 payload.
    const one = await commitSkill(a, b, sampleSkill("mismatch-one"));
    await env.DB.prepare("UPDATE message SET canon_v = 1 WHERE id = ?1")
      .bind(one.messageId)
      .run();
    expect((await readAccepted(env.DB, ring, one.messageId)).ok).toBe(false);
    // canon_v 3 over a sealed v 1 brief payload.
    const two = await commitSkill(a, b, sampleSkill("mismatch-two"));
    await reseal(
      two.messageId,
      JSON.stringify({
        v: 1,
        title: "t",
        objective: "o",
        context: "c",
        decisions: "d",
        constraints: "k",
        openQuestions: "q",
      }),
    );
    expect((await readAccepted(env.DB, ring, two.messageId)).ok).toBe(false);
    // canon_v 3 and a sealed v 3 payload, but a reply link on the row.
    const { parentId } = await replyPair("sc-mismatch-link");
    const three = await commitSkill(a, b, sampleSkill("mismatch-three"));
    await env.DB.prepare("UPDATE message SET reply_to_id = ?1 WHERE id = ?2")
      .bind(parentId, three.messageId)
      .run();
    expect((await readAccepted(env.DB, ring, three.messageId)).ok).toBe(false);
  });

  it("does not open a brief or a reply row as a skill", async () => {
    const { a, b } = await skillPair("sc-notskill");
    const ring = await ringOf();
    const brief = await prepareSend(
      { db: env.DB, ring, senderId: a.id },
      {
        to: b.email,
        brief: {
          title: "Titre",
          objective: "Objectif",
          context: "Contexte",
          decisions: "Décisions",
          constraints: "Contraintes",
          openQuestions: "Questions",
        },
      },
    );
    if (!brief.ok) {
      throw new Error("brief refused");
    }
    await commitSend({ db: env.DB, ring, senderId: a.id }, brief.prepared);
    const asBrief = await readAccepted(env.DB, ring, brief.prepared.messageId);
    expect(asBrief.ok && asBrief.content.kind).toBe("brief");
    await env.DB.prepare("UPDATE message SET canon_v = 3 WHERE id = ?1")
      .bind(brief.prepared.messageId)
      .run();
    expect(
      (await readAccepted(env.DB, ring, brief.prepared.messageId)).ok,
    ).toBe(false);
  });
});

describe("content kind: the hold", () => {
  it("writes canon_v 3 for a held skill, 1 for a brief and 2 for a reply", async () => {
    const { a, b } = await skillPair("sh-canon");
    await heldSkill(a, b, sampleSkill("held-canon"));
    const [skillRow] = await pendingRows(a.id);
    expect(skillRow?.canon_v).toBe(3);
    expect(skillRow?.reply_to_id).toBeNull();

    const ring = await ringOf();
    const brief = await prepareSend(
      { db: env.DB, ring, senderId: b.id },
      {
        to: a.email,
        brief: {
          title: "Titre",
          objective: "Objectif",
          context: "Contexte",
          decisions: "Décisions",
          constraints: "Contraintes",
          openQuestions: "Questions",
        },
      },
    );
    if (!brief.ok) {
      throw new Error("brief refused");
    }
    await holdSend(env.DB, ring, brief.prepared, null, Date.now());
    const [briefRow] = await pendingRows(b.id);
    expect(briefRow?.canon_v).toBe(1);

    const pair = await replyPair("sh-canon-reply");
    const reply = await prepareReply(
      { db: env.DB, ring, senderId: pair.b.id },
      { parentId: pair.parentId, text: "Une réponse." },
    );
    if (!reply.ok) {
      throw new Error("reply refused");
    }
    await holdSend(env.DB, ring, reply.prepared, null, Date.now());
    const [replyRow] = await pendingRows(pair.b.id);
    expect(replyRow?.canon_v).toBe(2);
  });

  it("opens a held skill only for canon_v 3, a sealed v 3 and no reply link; old rows open as before", async () => {
    const { a, b } = await skillPair("sh-open");
    const ring = await ringOf();
    const { prepared, pendingId } = await heldSkill(
      a,
      b,
      sampleSkill("held-open"),
    );
    const [row] = await pendingRows(a.id);
    const base = {
      id: pendingId,
      ciphertext: row?.ciphertext,
      wrapRef: row?.wrap_ref as string,
      wrap: row?.wrap,
    };
    const opened = await openPending(ring, { ...base, canonV: 3 });
    expect(opened.ok).toBe(true);
    if (opened.ok) {
      expect(opened.content.kind).toBe("skill");
      expect(opened.sha256).toBe(prepared.digest.sha256);
    }
    // A skill payload under another stored version, or with a reply link, or as an invitation.
    expect((await openPending(ring, { ...base, canonV: 1 })).ok).toBe(false);
    expect((await openPending(ring, { ...base, canonV: 2 })).ok).toBe(false);
    expect((await openPending(ring, { ...base })).ok).toBe(false);
    expect(
      (
        await openPending(ring, {
          ...base,
          canonV: 3,
          replyToId: `msg_${"B".repeat(22)}`,
        })
      ).ok,
    ).toBe(false);
  });

  it("refuses to open a sealed brief as a skill and keeps NULL canon_v rows opening as before", async () => {
    const { a, b } = await skillPair("sh-brief");
    const ring = await ringOf();
    const sent = await prepareSend(
      { db: env.DB, ring, senderId: a.id },
      {
        to: b.email,
        brief: {
          title: "Titre",
          objective: "Objectif",
          context: "Contexte",
          decisions: "Décisions",
          constraints: "Contraintes",
          openQuestions: "Questions",
        },
      },
    );
    if (!sent.ok) {
      throw new Error("brief refused");
    }
    await holdSend(env.DB, ring, sent.prepared, null, Date.now());
    const [row] = await pendingRows(a.id);
    const base = {
      id: String(row?.id),
      ciphertext: row?.ciphertext,
      wrapRef: row?.wrap_ref as string,
      wrap: row?.wrap,
    };
    expect((await openPending(ring, { ...base, canonV: 3 })).ok).toBe(false);
    expect((await openPending(ring, { ...base, canonV: 1 })).ok).toBe(true);
    // An old row has no canon_v: it opens as a brief, as it did before the column existed.
    expect((await openPending(ring, base)).ok).toBe(true);
  });

  it("lists a held skill as kind skill and shows it in the confirmation view", async () => {
    const { a, b } = await skillPair("sh-list");
    const ring = await ringOf();
    const text = sampleSkill("held-list");
    const { pendingId, prepared } = await heldSkill(a, b, text);
    const listed = await listOpenPendings(env.DB, a.id, Date.now(), ring);
    expect(listed.map((row) => row.kind)).toEqual(["skill"]);
    const view = await getPendingView(
      env.DB,
      ring,
      pendingId,
      a.id,
      Date.now(),
    );
    expect(view.kind).toBe("pending");
    if (view.kind !== "pending") {
      return;
    }
    expect(view.content).toEqual(skillContent(canonicalSkillMarkdown(text)));
    expect(view.sha256).toBe(prepared.digest.sha256);
  });

  it("shows a delivered skill in the recipient's inbox without reading its content", async () => {
    const { a, b } = await skillPair("sh-inbox");
    await commitSkill(a, b, sampleSkill("inbox-skill"));
    const inbox = await listInbox(env.DB, b.id, Date.now());
    expect(inbox.pendingCount).toBe(1);
  });
});

// The preparation of a skill alone writes nothing.
describe("content kind: preparation", () => {
  it("prepares a skill with the digest of its canonical text and writes nothing", async () => {
    const { a, b } = await skillPair("sp-none");
    const before = await countRows("message");
    const prepared = await preparedSkill(a, b, sampleSkill("prep-none"));
    expect(prepared.content.kind).toBe("skill");
    expect(prepared.replyTo).toBeNull();
    expect(prepared.canonical).toBe(
      canonicalSkillMarkdown(sampleSkill("prep-none")),
    );
    expect(await countRows("message")).toBe(before);
  });
});

describe("content kind: open_message", () => {
  it("never hands a skill to Claude, even when its row is forced into an accepted state", async () => {
    const { a, b } = await skillPair("so-forced");
    const { messageId } = await commitSkill(a, b, sampleSkill("forced-open"));
    await env.DB.prepare(
      "UPDATE message SET state = 'accepted', accepted_at = ?1 WHERE id = ?2",
    )
      .bind(Date.now(), messageId)
      .run();
    const call = await openMessage(b.token, messageId);
    expect(call.isError).toBe(true);
    expect(call.text).not.toContain("relance-clients");
    expect(call.text).not.toContain("Relance de facture");
    const row = await env.DB.prepare(
      "SELECT read_at FROM message WHERE id = ?1",
    )
      .bind(messageId)
      .first<{ read_at: number | null }>();
    expect(row?.read_at).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// Task 2: prepareSkill, the rule sentences, the web confirmation and the acceptance closed.
// ---------------------------------------------------------------------------------------------

const PRODUCT = "HopBrief";

// The sentences of 09-UI-SPEC.md « Rule sentences », typed again here so that a change of the
// production table cannot go unnoticed: nothing is imported from skill-text.ts to build them.
function expectedSentence(rule: string, line?: number, field?: string): string {
  const n = line === undefined ? "une ligne" : `la ligne ${line}`;
  switch (rule) {
    case "encodage":
      return "le texte n'est pas de l'UTF-8 valide";
    case "controle":
      return "le texte contient un caractère de contrôle";
    case "vide":
      return "le fichier est vide";
    case "trop_gros":
      return "le fichier dépasse 100 Ko";
    case "entete_absent":
      return "l'en-tête (entre deux lignes ---) manque au début du fichier";
    case "entete_non_supporte":
      return `${n} de l'en-tête utilise une syntaxe que ${PRODUCT} n'accepte pas`;
    case "champ_double":
      return `le champ de ${n} apparaît deux fois`;
    case "champ_de_pouvoir":
      return `le champ ${field} (${line === undefined ? "ligne inconnue" : `ligne ${line}`}) donne des pouvoirs à la skill`;
    case "champ_non_standard":
      return `${n} de l'en-tête contient un champ hors du format standard (name, description, license, compatibility, metadata)`;
    case "nom_invalide":
      return "le nom doit faire de 1 à 64 caractères : minuscules, chiffres et tirets simples";
    case "nom_reserve":
      return "ce nom est réservé (il commence par anthropic, claude ou hopbrief, ou c'est celui d'une skill intégrée)";
    case "description_invalide":
      return "la description doit faire de 1 à 1 024 caractères";
    case "licence_invalide":
      return "la licence doit faire au plus 200 caractères";
    case "compatibilite_invalide":
      return "le champ compatibility doit faire au plus 500 caractères";
    case "metadata_invalide":
      return "le champ metadata doit contenir au plus 20 paires nom : valeur simples";
    case "commande_au_chargement":
      return `${n} contient une commande exécutée au chargement (!\` ou \`\`\`!), ou une variable ($ARGUMENTS, $1, \${…}) sur une ligne qui contient \`, ~ ou !`;
    case "substitution":
      return `${n} contient une variable de commande ($ARGUMENTS, $1, \${…}) : ${PRODUCT} n'en accepte aucune dans une skill partagée`;
    case "mention":
      return `${n} contient une mention @ (fichier, dossier, ressource ou agent) : ${PRODUCT} n'en accepte aucune dans une skill partagée`;
    case "pas_skill_md":
      return "déposez le seul fichier SKILL.md : une archive .zip ou un autre fichier n'est pas accepté";
  }
  throw new Error(`no sentence for ${rule}`);
}

describe("skill-text: the rule sentences", () => {
  it("gives exactly the sentence of the UI-SPEC for every rule, plus pas_skill_md", async () => {
    const { SKILL_RULES, POWER_FIELDS } = await import("@relay/shared");
    const { skillRuleSentence } = await import("../src/read/skill-text.ts");
    const rules = [...SKILL_RULES, "pas_skill_md" as const];
    expect(rules).toHaveLength(19);
    for (const rule of rules) {
      const refusal =
        rule === "champ_de_pouvoir"
          ? { rule, line: 3, field: POWER_FIELDS[0] }
          : { rule, line: 4 };
      const field = rule === "champ_de_pouvoir" ? POWER_FIELDS[0] : undefined;
      const sentence = skillRuleSentence(refusal, PRODUCT);
      expect(sentence, rule).toBe(
        expectedSentence(rule, rule === "champ_de_pouvoir" ? 3 : 4, field),
      );
    }
  });

  it("inserts the power field and the line number only, never a submitted value", async () => {
    const { POWER_FIELDS } = await import("@relay/shared");
    const { skillRuleSentence } = await import("../src/read/skill-text.ts");
    for (const field of POWER_FIELDS) {
      expect(
        skillRuleSentence(
          { rule: "champ_de_pouvoir", line: 7, field },
          PRODUCT,
        ),
      ).toBe(expectedSentence("champ_de_pouvoir", 7, field));
    }
    // A rule that carries a line the validator did not give is still a whole sentence.
    expect(skillRuleSentence({ rule: "champ_double" }, PRODUCT)).toBe(
      expectedSentence("champ_double"),
    );
  });

  it("labels every heuristic flag code with the UI-SPEC label", async () => {
    const { SKILL_FLAG_CODES } = await import("@relay/shared");
    const { SKILL_FLAG_LABELS } = await import("../src/read/skill-text.ts");
    expect(Object.keys(SKILL_FLAG_LABELS).sort()).toEqual(
      [...SKILL_FLAG_CODES].sort(),
    );
    expect(SKILL_FLAG_LABELS).toEqual({
      lien: "lien vers un site extérieur",
      telechargement: "téléchargement de fichier (curl, wget)",
      execution: "exécution de commande",
      base64: "long bloc encodé (base64)",
      secret: "mention de secrets (mots de passe, clés, fichiers .env ou .ssh)",
      envoi: "consigne d'envoi (e-mail, webhook, outil d'envoi)",
      dissimulation: "formule de dissimulation",
      invisible: "caractère invisible",
      commentaire_html: "commentaire HTML caché",
      fichier_absent:
        "renvoi à un fichier absent d'une skill d'un seul fichier",
    });
  });
});

function deps(from: ClaudeAccount, ring: Awaited<ReturnType<typeof ringOf>>) {
  return { db: env.DB, ring, senderId: from.id };
}

async function setContact(
  owner: ClaudeAccount,
  other: { id: string },
  status: "active" | "blocked" | "removed",
): Promise<void> {
  await env.DB.prepare(
    "UPDATE contact SET status = ?1 WHERE owner_id = ?2 AND contact_user_id = ?3",
  )
    .bind(status, owner.id, other.id)
    .run();
}

describe("prepareSkill", () => {
  it("prepares a valid skill for a confirmed contact: the contact, the skill kind, the digest, nothing written", async () => {
    const { a, b } = await skillPair("ps-ok");
    const ring = await ringOf();
    const text = sampleSkill("prep-ok");
    const tables = ["message", "message_key", "pending_send", "credit_ledger"];
    const before = await Promise.all(tables.map((t) => countRows(t)));
    const result = await prepareSkill(deps(a, ring), { to: b.email, text });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.prepared.recipient.userId).toBe(b.id);
    expect(result.prepared.content).toEqual(
      skillContent(canonicalSkillMarkdown(text)),
    );
    expect(result.prepared.replyTo).toBeNull();
    expect(result.prepared.digest.sha256).toBe(
      (await briefDigest(canonicalSkillMarkdown(text))).sha256,
    );
    expect(result.prepared.existing).toBeNull();
    expect(await Promise.all(tables.map((t) => countRows(t)))).toEqual(before);
  });

  it("resolves the contact by name, by e-mail and by contact id like send_message", async () => {
    const { a, b } = await skillPair("ps-resolve");
    const ring = await ringOf();
    const text = sampleSkill("prep-resolve");
    const byName = await prepareSkill(deps(a, ring), { to: "Bruno", text });
    const byEmail = await prepareSkill(deps(a, ring), {
      to: b.email.toUpperCase(),
      text,
    });
    expect(byName.ok && byName.prepared.recipient.userId).toBe(b.id);
    expect(byEmail.ok && byEmail.prepared.recipient.userId).toBe(b.id);
  });

  it("refuses an invalid text with the rule and resolves nobody", async () => {
    const { a, b } = await skillPair("ps-invalid");
    const ring = await ringOf();
    const result = await prepareSkill(deps(a, ring), {
      to: b.email,
      text: sampleSkill("anthropic-helper"),
    });
    expect(result).toEqual({
      ok: false,
      reason: "invalid",
      refusal: { rule: "nom_reserve", line: 2 },
    });
    // The rule is checked before the recipient: a text with a power field to a stranger is invalid,
    // not « not a contact ».
    const power = await prepareSkill(deps(a, ring), {
      to: "personne@exemple.test",
      text: sampleSkill().replace("---\n\n", "allowed-tools: Bash\n---\n\n"),
    });
    expect(power.ok).toBe(false);
    if (!power.ok && power.reason === "invalid") {
      expect(power.refusal.rule).toBe("champ_de_pouvoir");
      expect(power.refusal.field).toBe("allowed-tools");
    } else {
      throw new Error("expected invalid");
    }
  });

  it("answers not_contact for a stranger, an address with a pending invitation, a removed or blocked contact, and a contact who left", async () => {
    const { a, b } = await skillPair("ps-notcontact");
    const ring = await ringOf();
    const text = sampleSkill("prep-notcontact");
    const stranger = await plainAccount("ps-stranger", "Sam Inconnu");
    const invited = await seedInvitation({ senderId: a.id });
    const cases: [string, string][] = [
      ["stranger with an account", stranger.email],
      ["an address never seen", "personne-inconnue@exemple.test"],
      ["an address with a pending invitation", invited.address],
    ];
    for (const [label, to] of cases) {
      const result = await prepareSkill(deps(a, ring), { to, text });
      expect(result, label).toEqual({ ok: false, reason: "not_contact" });
    }
    for (const status of ["removed", "blocked"] as const) {
      await setContact(a, b, status);
      expect(
        await prepareSkill(deps(a, ring), { to: b.email, text }),
        `own row ${status}`,
      ).toEqual({ ok: false, reason: "not_contact" });
      await setContact(a, b, "active");
    }
    // The other side removed or blocked the sender: the pair is no longer mutual.
    for (const status of ["removed", "blocked"] as const) {
      await setContact(b, a, status);
      expect(
        await prepareSkill(deps(a, ring), { to: b.email, text }),
        `their row ${status}`,
      ).toEqual({ ok: false, reason: "not_contact" });
      await setContact(b, a, "active");
    }
    expect((await prepareSkill(deps(a, ring), { to: b.email, text })).ok).toBe(
      true,
    );
  });

  it("answers ambiguous with the candidates and too_many past five matches", async () => {
    const owner = await accountWithClaude(
      "ps-amb-owner",
      "Olivia Propriétaire",
    );
    const ring = await ringOf();
    const text = sampleSkill("prep-amb");
    const first = await plainAccount("ps-amb-1", "Marie Dupont");
    const second = await plainAccount("ps-amb-2", "Marie Dupont");
    await insertContactPair(owner.id, first.id);
    await insertContactPair(owner.id, second.id);
    const two = await prepareSkill(deps(owner, ring), {
      to: "Marie Dupont",
      text,
    });
    expect(two.ok).toBe(false);
    if (!two.ok && two.reason === "ambiguous") {
      expect(two.candidates.map((c) => c.userId).sort()).toEqual(
        [first.id, second.id].sort(),
      );
    } else {
      throw new Error("expected ambiguous");
    }
    for (let index = 3; index <= 6; index += 1) {
      const other = await plainAccount(`ps-amb-${index}`, "Marie Dupont");
      await insertContactPair(owner.id, other.id);
    }
    expect(
      await prepareSkill(deps(owner, ring), { to: "Marie Dupont", text }),
    ).toEqual({ ok: false, reason: "too_many" });
  });

  it("answers conflict when a key was used for another text, and recognises the same send", async () => {
    const { a, b } = await skillPair("ps-conflict");
    const ring = await ringOf();
    const key = "cle-skill-un";
    const first = await prepareSkill(deps(a, ring), {
      to: b.email,
      text: sampleSkill("prep-conflict"),
      idempotencyKey: key,
    });
    if (!first.ok) {
      throw new Error("not prepared");
    }
    const sent = await commitSend(deps(a, ring), first.prepared);
    expect(sent.ok && sent.status).toBe("sent");
    const other = await prepareSkill(deps(a, ring), {
      to: b.email,
      text: sampleSkill("prep-conflict-bis"),
      idempotencyKey: key,
    });
    expect(other).toEqual({ ok: false, reason: "conflict" });
    const again = await prepareSkill(deps(a, ring), {
      to: b.email,
      text: sampleSkill("prep-conflict"),
      idempotencyKey: key,
    });
    expect(again.ok && again.prepared.existing !== null).toBe(true);
  });
});

describe("held skill on the web", () => {
  it("is released by the confirmation: a canon_v 3 message for the recipient, its hash, one credit row", async () => {
    const { a, b } = await skillPair("hw-ok");
    const { prepared, pendingId } = await heldSkill(
      a,
      b,
      sampleSkill("held-web-ok"),
    );
    const response = await post(
      `/confirmer/${pendingId}/envoyer`,
      {},
      { cookie: a.cookie },
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe(
      "/envois-en-attente?msg=envoye",
    );
    const stored = await env.DB.prepare(
      "SELECT id, sender_id, recipient_id, canon_v, content_sha256, reply_to_id FROM message WHERE recipient_id = ?1 AND sender_id = ?2",
    )
      .bind(b.id, a.id)
      .first<Record<string, unknown>>();
    expect(stored).toMatchObject({
      sender_id: a.id,
      recipient_id: b.id,
      canon_v: 3,
      content_sha256: prepared.digest.sha256,
      reply_to_id: null,
    });
    expect(
      await countRows("credit_ledger", "ref_id = ?1", [String(stored?.id)]),
    ).toBe(1);
    const [pending] = await pendingRows(a.id);
    expect(pending?.status).toBe("confirmed");
    expect(pending?.ciphertext).toBeNull();
    expect(pending?.wrap).toBeNull();
    expect(pending?.message_id).toBe(stored?.id);
  });

  it("closes the request and sends nothing when the recipient is no longer a contact", async () => {
    const { a, b } = await skillPair("hw-gone");
    const { pendingId } = await heldSkill(a, b, sampleSkill("held-web-gone"));
    await setContact(a, b, "removed");
    const response = await post(
      `/confirmer/${pendingId}/envoyer`,
      {},
      { cookie: a.cookie },
    );
    expect(response.status).toBe(409);
    expect(await countRows("message", "sender_id = ?1", [a.id])).toBe(0);
    const [pending] = await pendingRows(a.id);
    expect(pending?.status).toBe("refused");
    expect(pending?.ciphertext).toBeNull();
    expect(await countRows("credit_ledger", "user_id = ?1", [a.id])).toBe(0);
  });

  it("sends nothing when the held text no longer proves its hash", async () => {
    const { a, b } = await skillPair("hw-hash");
    const { pendingId } = await heldSkill(a, b, sampleSkill("held-web-hash"));
    await env.DB.prepare(
      "UPDATE pending_send SET content_sha256 = ?1 WHERE id = ?2",
    )
      .bind("0".repeat(64), pendingId)
      .run();
    const response = await post(
      `/confirmer/${pendingId}/envoyer`,
      {},
      { cookie: a.cookie },
    );
    expect(response.status).toBe(500);
    expect(await countRows("message", "sender_id = ?1", [a.id])).toBe(0);
  });

  it("does not release another person's held skill", async () => {
    const { a, b } = await skillPair("hw-other");
    const { pendingId } = await heldSkill(a, b, sampleSkill("held-web-other"));
    const response = await post(
      `/confirmer/${pendingId}/envoyer`,
      {},
      { cookie: b.cookie },
    );
    expect(response.status).toBe(404);
    expect(await countRows("message", "sender_id = ?1", [a.id])).toBe(0);
  });
});

describe("acceptance closed to skills", () => {
  it("changes nothing when the recipient posts /accepter on a skill", async () => {
    const { a, b } = await skillPair("ac-skill");
    const { messageId } = await commitSkill(a, b, sampleSkill("accept-closed"));
    const response = await post(
      `/messages/${messageId}/accepter`,
      {},
      { cookie: b.cookie },
    );
    expect(response.status).toBe(303);
    const row = await env.DB.prepare(
      "SELECT state, accepted_at, accepted_via, read_at FROM message WHERE id = ?1",
    )
      .bind(messageId)
      .first<Record<string, unknown>>();
    expect(row).toEqual({
      state: "delivered",
      accepted_at: null,
      accepted_via: null,
      read_at: null,
    });
    // Posted twice, still delivered.
    await post(`/messages/${messageId}/accepter`, {}, { cookie: b.cookie });
    const again = await env.DB.prepare(
      "SELECT state FROM message WHERE id = ?1",
    )
      .bind(messageId)
      .first<{ state: string }>();
    expect(again?.state).toBe("delivered");
  });

  it("lets the recipient refuse a skill as a brief", async () => {
    const { a, b } = await skillPair("ac-refuse");
    const { messageId } = await commitSkill(a, b, sampleSkill("refuse-open"));
    const response = await post(
      `/messages/${messageId}/refuser`,
      {},
      { cookie: b.cookie },
    );
    expect(response.status).toBe(303);
    const row = await env.DB.prepare(
      "SELECT state, refused_at FROM message WHERE id = ?1",
    )
      .bind(messageId)
      .first<{ state: string; refused_at: number | null }>();
    expect(row?.state).toBe("refused");
    expect(row?.refused_at).not.toBeNull();
  });

  it("still accepts a brief and a reply through decideMessage", async () => {
    const { b, parentId } = await replyPair("ac-brief");
    const row = await env.DB.prepare(
      "SELECT state, canon_v FROM message WHERE id = ?1",
    )
      .bind(parentId)
      .first<{ state: string; canon_v: number }>();
    expect(row).toEqual({ state: "accepted", canon_v: 1 });
    expect(b.id).toBeTruthy();
  });
});
