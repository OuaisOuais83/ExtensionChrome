// The single confidentiality wording of the service (PLAT-03), written once and quoted everywhere.
// It stays in the future tense until phase 3 delivers per-message keys and expiry; the switch of
// tense happens in this one constant and every quote follows.
export const CONFIDENTIALITY_STATEMENT_FR =
  "Dès l'ouverture de l'envoi de messages, chaque message sera chiffré en transit et au repos, avec une clé propre à chaque message et une expiration courte, et aucun contenu n'apparaîtra dans les journaux.";
