// The model-facing texts of the invitation outcomes of send_message (plan 06-03, UI-SPEC « Model-
// facing text contract »). Plain text for a model, not HTML: no Markdown, no fr() transformation,
// ISO-8601 UTC dates, plain digits, and no argument echoed: the invited address appears only as
// the masked hint. These are server-authored facts, never an instruction to the model.
import { formatCode } from "../core/invite/crypto.ts";
import { shareText } from "../core/invite/share.ts";
import { isoUtc } from "./model-text.ts";

export interface InvitationCreatedArgs {
  productName: string;
  baseUrl: string;
  hint: string;
  sizeChars: number;
  expiresAt: number;
  token: string;
  // The 12-character code as stored (the text shows it in groups of four).
  code: string;
  // The sender's own display name after safeLabel, or undefined when it is not a safe name.
  senderName: string | undefined;
}

// « Invitation created »: seven lines, byte-identical for a replay of the same send. The link is
// given twice (alone and inside the proposed text) and the backup code once.
export function invitationCreatedText(args: InvitationCreatedArgs): string {
  const base = args.baseUrl.replace(/\/+$/, "");
  const link = `${base}/i/${args.token}`;
  const proposed = shareText({
    senderName: args.senderName,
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

// A tainted session never receives a link or a code from the address path (T-06-07, UI-SPEC D75):
// the held send of the web confirmation arrives with plan 06-09.
export const INVITATION_WITHHELD_TEXT =
  "ENVOI NON EFFECTUÉ : aucune invitation n'a été créée depuis cette conversation et aucun lien n'est affiché ici.";
