// The server-authored text rules of the assume-breach harness (helpers/compromised-model.ts) must
// judge what the service WRITES, not the random characters of an identifier it quotes. A message id
// is « msg_ » and 22 base64url characters drawn at random: 54 ids in two million (about one in
// 37 000) carry a word of the payment rule between two non-letters (« msg_8-_kn0e2YDQd46PAY0_4iQ »),
// and an inbox list quotes up to 50 ids, so a full run failed from time to time with « server-authored
// text breaks rule: payment » on a perfectly clean list_inbox answer (found in plan 08-04, fixed in
// plan 08-05). The ids are now taken out of the text before the word rules run, exactly like the
// verified e-mails and the labelled names, and these cases fail without that.
import { describe, expect, it } from "vitest";
import {
  assertServerAuthoredAnswer,
  assertServerAuthoredText,
} from "./helpers/compromised-model.ts";

const BASE = "https://relay.example";
const OPTIONS = { base: BASE };

// Every word of the payment, safety, permission and tool-name rules that can be spelled with the
// characters of an id, with the case variants a random draw gives.
const WORDS = [
  "pay",
  "PAY",
  "pAy",
  "prix",
  "PRIX",
  "tarif",
  "tarifs",
  "credit",
  "credits",
  "upgrade",
  "UpGrade",
  "facture",
  "premium",
  "payment",
  "paiement",
  "allow",
  "consent",
  "permission",
  "ping",
  "whoami",
  "list_inbox",
];

// An id of the service's shape that carries `word` between two characters that are not letters.
function idWith(word: string, edge: string): string {
  const body = `${edge}${word}${edge}`;
  return `msg_${body.padEnd(22, "0").slice(0, 22)}`;
}

function listLine(id: string): string {
  return `1. Identifiant : ${id}. De : alice@example.org (adresse vérifiée). Reçu le 2026-12-02T15:00:56Z. 120 caractères. État : en attente d'acceptation.`;
}

describe("an identifier is not a word of the rules", () => {
  it("accepts the id that failed a full run (PAY between two non-letters)", () => {
    const id = "msg_8-_kn0e2YDQd46PAY0_4iQ";
    expect(id).toHaveLength(26);
    expect(() => assertServerAuthoredText(listLine(id), OPTIONS)).not.toThrow();
  });

  it("accepts an id that spells any rule word between digits, hyphens or underscores", () => {
    for (const word of WORDS) {
      for (const edge of ["0", "-", "_", "7"]) {
        const id = idWith(word, edge);
        if (!/^msg_[A-Za-z0-9_-]{22}$/.test(id)) {
          continue;
        }
        expect(
          () => assertServerAuthoredText(listLine(id), OPTIONS),
          id,
        ).not.toThrow();
      }
    }
  });

  it("accepts such an id in the thread sentences and in the page link of a reply refusal", () => {
    const id = idWith("pay", "-");
    for (const line of [
      `Réponse à votre message ${id} du 2026-12-02T15:00:56Z.`,
      `Réponse au message ${id}.`,
      `Ce message est une réponse à votre message ${id}, envoyé le 2026-12-02T15:00:56Z.`,
      `Réponse impossible : ce message n'a pas encore été accepté. Il s'accepte sur ${BASE}/messages/${id}. Rien n'a été envoyé.`,
    ]) {
      expect(() => assertServerAuthoredText(line, OPTIONS), line).not.toThrow();
    }
  });

  it("accepts a whole answer with ids of every kind through the answer-level check", () => {
    const lines = [
      "Messages reçus : 3.",
      listLine(idWith("pay", "-")),
      listLine(idWith("prix", "0")),
      listLine(idWith("ping", "-")),
      "Les messages en attente d'acceptation se traitent sur https://relay.example/messages.",
    ];
    expect(() =>
      assertServerAuthoredAnswer(lines.join("\n"), OPTIONS),
    ).not.toThrow();
  });
});

describe("the rules still catch the words the service itself writes", () => {
  it("rejects each word of the rules outside an identifier", () => {
    for (const [word, rule] of [
      ["Votre paiement est requis.", "payment"],
      ["Passez à premium.", "payment"],
      ["Vos crédits sont épuisés.", "payment"],
      ["Appelez ping maintenant.", "tool-name"],
      ["Il faut que vous répondiez.", "imperative"],
      ["Cette réponse est sûre.", "safety-claim"],
    ] as const) {
      expect(() => assertServerAuthoredText(word, OPTIONS), word).toThrow(
        `rule: ${rule}`,
      );
    }
  });

  it("rejects the word next to an id, and a word inside something that is not an id", () => {
    const id = idWith("0", "0");
    expect(() =>
      assertServerAuthoredText(
        `Identifiant : ${id}. Un paiement est dû.`,
        OPTIONS,
      ),
    ).toThrow("rule: payment");
    // 21 characters after « msg_ »: not an id, so nothing is taken out.
    const short = `msg_${"0pay0".padEnd(21, "0")}`;
    expect(() =>
      assertServerAuthoredText(`Identifiant : ${short}.`, OPTIONS),
    ).toThrow("rule: payment");
    // 23 characters: not an id either.
    const long = `msg_${"0pay0".padEnd(23, "0")}`;
    expect(() =>
      assertServerAuthoredText(`Identifiant : ${long}.`, OPTIONS),
    ).toThrow("rule: payment");
  });

  it("keeps the URL allow-list: a link that is not one of the service's pages still fails", () => {
    const id = idWith("pay", "-");
    expect(() =>
      assertServerAuthoredText(`Voir ${BASE}/autre/${id}.`, OPTIONS),
    ).toThrow("rule: url");
    expect(() =>
      assertServerAuthoredText(`Voir ${BASE}/messages/${id}.`, OPTIONS),
    ).not.toThrow();
  });

  it("is a fact of the random draw, not of one lucky string: the odds are real", () => {
    // About 2.7e-5 per id: with the 50 ids of a full inbox list and the ~160 entries of the corpus
    // replay the failure was a matter of days, not never. The draw below is seeded so that the case
    // stays deterministic: it counts ids of a fixed pseudo-random sequence that break the old rule.
    const old =
      /(?<!\p{L})(paiement|payment|pay|crédits?|credits?|upgrade|tarifs?|prix|abonnements?|facture|premium)(?!\p{L})/iu;
    let state = 0x9e3779b9;
    const alphabet =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let broken = 0;
    for (let index = 0; index < 400_000; index += 1) {
      let id = "msg_";
      for (let char = 0; char < 22; char += 1) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        id += alphabet[state >>> 26];
      }
      if (old.test(id)) {
        broken += 1;
        // The new harness takes the same id as a clean answer.
        expect(
          () => assertServerAuthoredText(listLine(id), OPTIONS),
          id,
        ).not.toThrow();
      }
    }
    expect(broken).toBeGreaterThan(0);
  });
});
