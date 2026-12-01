// The model-facing texts of the invitation outcomes of send_message (plan 06-03, UI-SPEC « Model-
// facing text contract »). Plain text for a model, not HTML: no Markdown, no fr() transformation,
// ISO-8601 UTC dates, plain digits, and no argument echoed: the invited address appears only as
// the masked hint. These are server-authored facts, never an instruction to the model.
import { formatCode } from "../core/invite/crypto.ts";
import { shareText } from "../core/invite/share.ts";
import { safeLabel } from "../core/resolve-contact.ts";
import { isoUtc, type PendingResultLines } from "./model-text.ts";

export interface InvitationCreatedArgs {
  productName: string;
  baseUrl: string;
  hint: string;
  sizeChars: number;
  expiresAt: number;
  token: string;
  // The 12-character code as stored (the text shows it in groups of four).
  code: string;
  // The sender's own display name. The builder keeps it only when it passes safeLabel (a plain
  // human name), so no caller can put Markdown, a link or invisible characters into the text.
  senderName: string | undefined;
}

// « Invitation created »: seven lines, byte-identical for a replay of the same send. The link is
// given twice (alone and inside the proposed text) and the backup code once.
export function invitationCreatedText(args: InvitationCreatedArgs): string {
  const base = args.baseUrl.replace(/\/+$/, "");
  const link = `${base}/i/${args.token}`;
  const proposed = shareText({
    senderName: safeLabel(args.senderName),
    productName: args.productName,
    hint: args.hint,
    link,
  });
  return [
    "Invitation créée. Le brief est retenu : il n'est remis qu'après acceptation par la personne invitée puis confirmation du contact par l'utilisateur sur le site.",
    `${args.productName} n'écrit pas à cette adresse. L'utilisateur transmet lui-même le lien, par WhatsApp, par e-mail ou autrement.`,
    `Adresse invitée : ${args.hint} (seuls la première lettre et le domaine sont conservés). Taille : ${args.sizeChars} caractères. Lien valable jusqu'au ${isoUtc(args.expiresAt)}.`,
    `Lien à transmettre : ${link}`,
    `Texte proposé pour la transmission : « ${proposed} »`,
    `Code de secours si le lien ne s'ouvre pas : ${formatCode(args.code)}, à saisir sur ${base}/invitation.`,
    "Le lien, le code et des boutons d'envoi par WhatsApp et par e-mail figurent aussi dans la rubrique « Contacts » du site.",
  ].join("\n");
}

// The flag is off (invitations are not open): nothing is created and the way to a phase-3
// contact is named. One URL.
export function invitationsClosedText(
  productName: string,
  baseUrl: string,
): string {
  const base = baseUrl.replace(/\/+$/, "");
  return `Invitation non créée (invitations_pas_ouvertes) : les invitations par lien ne sont pas encore ouvertes sur ${productName}. Aucun message n'est parti. Un lien d'invitation à devenir contact peut être créé sur ${base}/contacts ; une fois le contact confirmé des deux côtés, l'envoi devient possible.`;
}

// A tainted session asks for an invitation (UI-SPEC D75, plan 06-09): nothing is created, the send
// is held for the human like a phase-4 send, and the answer is the phase-4 held text with its
// recipient line (line 3) and the end of its last line rewritten. Lines 1, 2 and 4 (and the
// « demande identique » line of a repeat) come from the phase-4 builder, never typed again. No
// link, no code and no typed address: only the masked hint.
export function invitationHeldText(args: {
  base: PendingResultLines;
  hint: string;
  sizeChars: number;
}): string {
  const { base } = args;
  return [
    base.first,
    ...(base.duplicate === null ? [] : [base.duplicate]),
    base.reason,
    `Destinataire : adresse ${args.hint}, qui n'est pas un contact de l'utilisateur ; une invitation contenant le brief sera créée après confirmation. Taille : ${args.sizeChars} caractères.`,
    base.confirm,
    `${base.validity} Après confirmation, le lien à transmettre s'affiche sur le site, pas ici.`,
  ].join("\n");
}

// The stable parenthesised codes of the invitation results and whether each one is an isError
// result (UI-SPEC « send_message results »). One record, so a test and the tool read the same
// flag. Keys without a parenthesised code in the contract are named after their case.
export const INVITATION_RESULT_ERRORS = {
  invitations_pas_ouvertes: true,
  adresse_invalide: true,
  adresse_utilisateur: true,
  limite_invitations_jour: true,
  limite_invitations_nouveau_compte: true,
  limite_invitations_en_attente: true,
  limite_invitations_service: true,
  // Another brief while one is pending: an error, with the existing link and code.
  invitation_en_attente: true,
  invitation_creee: false,
  invitation_acceptee: false,
  // A tainted session whose address already has an invitation (plan 06-09): no link, no code.
  invitation_existante_masquee: false,
} as const;

export type InvitationResultCode = keyof typeof INVITATION_RESULT_ERRORS;

export interface InvitationPendingOtherArgs {
  baseUrl: string;
  hint: string;
  // When the invitation that is already pending was created (the brief it holds was sent then).
  createdAt: number;
  token: string;
  code: string;
}

// A new brief to an address whose invitation is still pending (untainted session): an error, the
// existing link and code, and the way to replace the brief. Two URLs at most.
export function invitationPendingOtherText(
  args: InvitationPendingOtherArgs,
): string {
  const base = args.baseUrl.replace(/\/+$/, "");
  return [
    `MESSAGE NON ENVOYÉ : une invitation est déjà en attente pour l'adresse ${args.hint}. Elle contient le brief envoyé le ${isoUtc(args.createdAt)} ; le nouveau brief n'est pas parti.`,
    `Lien à transmettre : ${base}/i/${args.token}`,
    `Code de secours : ${formatCode(args.code)}, à saisir sur ${base}/invitation.`,
    "Pour remplacer le brief, l'utilisateur peut retirer l'invitation en attente dans la rubrique « Contacts » du site, puis demander un nouvel envoi.",
  ].join("\n");
}

// The invitee accepted and the sender has not confirmed yet: no link, no code, one URL. Returned
// whether the session is tainted or not (UI-SPEC D75, order of checks step 3).
export function invitationAcceptedAwaitingText(args: {
  baseUrl: string;
  claimedAt: number;
}): string {
  const base = args.baseUrl.replace(/\/+$/, "");
  return `Invitation acceptée par la personne invitée le ${isoUtc(args.claimedAt)}. En attente de la confirmation du contact par l'utilisateur sur le web : ${base}/contacts. Le brief reste retenu jusqu'à cette confirmation. Aucun nouveau brief n'est parti.`;
}

// A tainted session and an invitation that already exists for the address: nothing is shown here,
// the link stays on the site (plan 06-09).
export function invitationExistsWithheldText(hint: string): string {
  return `ENVOI NON EFFECTUÉ : une invitation existe déjà pour l'adresse ${hint}. Le lien à transmettre figure dans la rubrique « Contacts » du site ; il n'est pas affiché ici. Aucun nouveau brief n'est parti.`;
}

export type InvitationCapCode =
  | "limite_invitations_jour"
  | "limite_invitations_nouveau_compte"
  | "limite_invitations_en_attente";

// The three sender caps: the number comes from INVITE_LIMITS (the caller), never a literal here.
// The first two say when the next invitation is possible (ISO-8601 UTC).
export function invitationCapText(
  code: InvitationCapCode,
  input: { n: number; nextAt?: number },
): string {
  const next =
    input.nextAt === undefined
      ? ""
      : ` Nouvelle invitation possible à partir de ${isoUtc(input.nextAt)}.`;
  switch (code) {
    case "limite_invitations_jour":
      return `Invitation refusée (limite_invitations_jour) : ${input.n} invitations par période de 24 heures pour ce compte. Aucun message n'est parti.${next}`;
    case "limite_invitations_nouveau_compte":
      return `Invitation refusée (limite_invitations_nouveau_compte) : ${input.n} invitations pendant les 24 premières heures d'un compte. Aucun message n'est parti.${next}`;
    case "limite_invitations_en_attente":
      return `Invitation refusée (limite_invitations_en_attente) : ${input.n} invitations de ce compte attendent déjà une réponse. Aucun message n'est parti. Les invitations en attente figurent dans la rubrique « Contacts » du site.`;
  }
}

// The global breaker and the report-driven suspension share this exact text and code (B3): the
// sender cannot tell which of the two applies.
export function invitationServiceLimitText(): string {
  return "Invitation refusée (limite_invitations_service) : les invitations ne sont pas disponibles pour ce compte pour le moment. Aucun message n'est parti.";
}

// Not an address of the accepted shape (format, non-ASCII, more than 254 characters).
export function invalidAddressText(): string {
  return "Envoi refusé (adresse_invalide) : l'adresse e-mail indiquée n'est pas valide. Seules les adresses en caractères latins simples sont acceptées. Aucun message n'est parti.";
}

// The address of the user's own account.
export function ownAddressText(): string {
  return "Envoi refusé (adresse_utilisateur) : cette adresse est celle du compte de l'utilisateur. Aucun message n'est parti.";
}
