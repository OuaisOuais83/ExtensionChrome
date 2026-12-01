// The links the sender transmits themselves (plan 06-02, UI-SPEC D59). The service sends nothing
// to the invited person: it only builds the text and the two links the sender's own WhatsApp or
// mail application opens. Pure string builders, no import of env.

export interface ShareTextArgs {
  // The sender's own display name (phase-3 charset rules), never the brief's title or free text.
  senderName: string | undefined;
  productName: string;
  // Masked hint « p***@domaine », never the full address.
  hint: string;
  link: string;
}

const TAIL = "Pour le lire, ouvrez ce lien et indiquez votre adresse";

// The fixed template and its nameless variant.
export function shareText(args: ShareTextArgs): string {
  const name = args.senderName?.trim();
  const opening =
    name === undefined || name === ""
      ? `Vous avez reçu un message avec ${args.productName}.`
      : `${name} vous a envoyé un message avec ${args.productName}.`;
  return `${opening} ${TAIL} ${args.hint} : ${args.link}`;
}

// WhatsApp's no-number form: the person chooses the recipient inside the application.
export function waLink(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

// No recipient: the sender types it in their own mail application (phase-3 D24 form).
export function mailtoLink(subject: string, body: string): string {
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function mailSubject(productName: string): string {
  return `Un message vous attend sur ${productName}`;
}
