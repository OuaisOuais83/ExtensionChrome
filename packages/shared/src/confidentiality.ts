// The single confidentiality wording of the service (PLAT-03), written once and quoted everywhere.
// Present tense only for mechanisms the deployment delivers (phase 3: a key per message, encryption
// in transit and at rest, no content in the logs, refusal to accept or read a message past its
// validity date). The destruction of the expired ciphertext is delivered by phase 5, so it stays
// in the future tense until then. Phase 5 moves that sentence to the present when the purge ships;
// phase 4 adds the Claude-side reading to /securite. The forbidden wording is listed in
// apps/server/test/securite.test.ts.
export const CONFIDENTIALITY_STATEMENT_FR =
  "Chaque message est chiffré en transit et au repos, avec une clé propre à chaque message, et aucun contenu n'apparaît dans les journaux. Chaque message a une durée de validité : passé ce délai, il ne peut plus être accepté ni lu. La destruction de son contenu chiffré à l'expiration arrivera avec le suivi des envois.";
