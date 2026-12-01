// The single confidentiality wording of the service (PLAT-03), written once and quoted everywhere.
// Present tense only for mechanisms the deployment delivers: a key per message, encryption in
// transit and at rest, no content in the logs (phase 3), refusal to accept or read a message past
// its validity date (phase 3) and the destruction of the expired ciphertext, done by the hourly
// run of phase 5. Every sentence is now in the present tense. The forbidden wording is listed in
// apps/server/test/securite.test.ts.
export const CONFIDENTIALITY_STATEMENT_FR =
  "Chaque message est chiffré en transit et au repos, avec une clé propre à chaque message, et aucun contenu n'apparaît dans les journaux. Chaque message a une durée de validité : passé ce délai, il ne peut plus être accepté ni lu, et son contenu chiffré est effacé.";
