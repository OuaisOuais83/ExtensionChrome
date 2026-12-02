// Notification e-mails of phase 3 (UI-SPEC P17). The mail says that something arrived or
// happened and from which verified address, never what it says: no title, no excerpt, no display
// name (D14), one link on our own host, no image, no tracking. The text and the HTML part carry the same
// sentences. Builders take plain values and resolve nothing themselves.
import { fmtDay, fr } from "../ui/page.tsx";
import { escapeHtml, type MailMessage } from "./sender.ts";

export interface MessageReceivedArgs {
  productName: string;
  baseUrl: string;
  to: string;
  // The sender's verified address, as stored by the sign-in (never a name they chose).
  senderEmail: string;
  sizeChars: number;
  messageId: string;
}

// French integers: U+00A0 between thousands.
function fmtInt(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

function characters(count: number): string {
  return `${fmtInt(count)} ${count === 1 ? "caractère" : "caractères"}`;
}

const FONT =
  "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const PARAGRAPH = "margin:0 0 16px";
// Same light-theme colours as the sign-in mail; the link is button-styled and its visible text
// is the full URL.
const LINK =
  "display:inline-block;padding:10px 16px;background:#006262;color:#F1FBFA;text-decoration:none;border-radius:6px;font-weight:700;overflow-wrap:anywhere;word-break:break-all";

function htmlPage(
  before: string[],
  link: string,
  after: string[],
  footer: string,
): string {
  const paragraph = (value: string) =>
    `<p style="${PARAGRAPH}">${escapeHtml(value)}</p>`;
  return [
    "<!doctype html>",
    '<html lang="fr"><head><meta charset="utf-8"></head>',
    `<body style="margin:0;padding:24px;background:#F1F6F6;color:#101818;${FONT};font-size:16px;line-height:1.5">`,
    ...before.map(paragraph),
    `<p style="${PARAGRAPH}"><a href="${escapeHtml(link)}" style="${LINK}">${escapeHtml(link)}</a></p>`,
    ...after.map(paragraph),
    `<p style="margin:24px 0 0;font-size:14px;color:#4B5554">${escapeHtml(footer)}</p>`,
    "</body></html>",
  ].join("");
}

export function buildMessageReceivedMail(
  args: MessageReceivedArgs,
): MailMessage {
  const link = `${args.baseUrl.replace(/\/+$/, "")}/messages/${args.messageId}`;
  const greeting = "Bonjour,";
  const arrived = fr(
    `${args.senderEmail} vous a envoyé un message (${characters(args.sizeChars)}).`,
  );
  const open = fr(
    "Pour voir de qui il vient, puis l'accepter ou le refuser, ouvrez cette page :",
  );
  const notIncluded = fr(
    "Le texte du message n'est pas inclus dans cet e-mail : il ne s'affiche qu'après votre acceptation.",
  );
  const stranger = fr(
    "Vous ne connaissez pas cette personne ? Ouvrez la page et refusez le message, ou ignorez cet e-mail.",
  );
  const footer = fr(
    `${args.productName} fonctionne avec Claude ; ce service n'est pas affilié à Anthropic.`,
  );
  const text = [
    greeting,
    "",
    arrived,
    "",
    open,
    "",
    link,
    "",
    notIncluded,
    "",
    stranger,
    "",
    footer,
    "",
  ].join("\n");
  const html = htmlPage(
    [greeting, arrived, open],
    link,
    [notIncluded, stranger],
    footer,
  );
  return {
    to: args.to,
    subject: `Nouveau message sur ${args.productName}`,
    text,
    html,
  };
}

export interface ContactRequestArgs {
  productName: string;
  baseUrl: string;
  // The inviter, who is asked to confirm.
  to: string;
  // The invitee's verified address, as stored by the sign-in (never a name they chose).
  inviteeEmail: string;
  invitationId: string;
  // « invitation »: the request was born from an invitation that holds a brief (plan 06-10,
  // UI-SPEC D66). Same kind, same subject, same single link; the sentences say that the address was
  // verified and that the brief is only handed over after the inviter's confirmation.
  variant?: "invitation";
}

function footerOf(productName: string): string {
  return fr(
    `${productName} fonctionne avec Claude ; ce service n'est pas affilié à Anthropic.`,
  );
}

// To the inviter, when the invitee accepted: nothing exists yet, the link opens the request page.
export function buildContactRequestMail(args: ContactRequestArgs): MailMessage {
  const link = `${args.baseUrl.replace(/\/+$/, "")}/contacts/demandes/${args.invitationId}`;
  const greeting = "Bonjour,";
  const held = args.variant === "invitation";
  const accepted = fr(
    held
      ? `${args.inviteeEmail} a accepté votre invitation. Cette adresse a été vérifiée par ${args.productName}.`
      : `${args.inviteeEmail} a accepté votre invitation à devenir contact.`,
  );
  const open = fr(
    held
      ? "Le brief que vous lui avez envoyé ne lui est remis qu'après votre confirmation. Pour confirmer ou refuser, ouvrez cette page :"
      : "Rien n'est créé tant que vous n'avez pas confirmé. Pour confirmer ou refuser, ouvrez cette page :",
  );
  const stranger = fr(
    held
      ? "Vous ne reconnaissez pas cette adresse ? Refusez la demande : le brief sera effacé sans être remis."
      : "Vous ne reconnaissez pas cette adresse ? Refusez la demande depuis la page, ou ignorez cet e-mail.",
  );
  const footer = footerOf(args.productName);
  const text = [
    greeting,
    "",
    accepted,
    "",
    open,
    "",
    link,
    "",
    stranger,
    "",
    footer,
    "",
  ].join("\n");
  const html = htmlPage([greeting, accepted, open], link, [stranger], footer);
  return {
    to: args.to,
    subject: `Une personne a accepté votre invitation sur ${args.productName}`,
    text,
    html,
  };
}

export interface ContactConfirmedArgs {
  productName: string;
  baseUrl: string;
  // The invitee, whose request was confirmed.
  to: string;
  // The inviter's verified address.
  inviterEmail: string;
  // The id of the invitation whose brief was just released (plan 06-10, UI-SPEC D66). Its presence
  // selects the invitation variant: the one link is the invitee's guide, and the mail says that the
  // message waits and that its text is not in the mail.
  guideInvitationId?: string;
}

// To the invitee, when the inviter confirmed: the contact exists on both sides.
export function buildContactConfirmedMail(
  args: ContactConfirmedArgs,
): MailMessage {
  const base = args.baseUrl.replace(/\/+$/, "");
  const greeting = "Bonjour,";
  const footer = footerOf(args.productName);
  const subject = `Votre contact est confirmé sur ${args.productName}`;
  if (args.guideInvitationId !== undefined) {
    const link = `${base}/premiers-pas/${args.guideInvitationId}`;
    const confirmed = fr(
      `${args.inviterEmail} a confirmé : vous êtes maintenant en contact, et son message vous attend.`,
    );
    const open = fr(
      "Pour le lire ici ou dans votre Claude, ouvrez cette page :",
    );
    const notIncluded = "Le texte du message n'est pas inclus dans cet e-mail.";
    const text = [
      greeting,
      "",
      confirmed,
      "",
      open,
      "",
      link,
      "",
      notIncluded,
      "",
      footer,
      "",
    ].join("\n");
    const html = htmlPage(
      [greeting, confirmed, open],
      link,
      [notIncluded],
      footer,
    );
    return { to: args.to, subject, text, html };
  }
  const link = `${base}/contacts`;
  const confirmed = fr(
    `${args.inviterEmail} a confirmé votre demande : vous êtes maintenant en contact.`,
  );
  const open = fr("Vous pouvez voir vos contacts sur cette page :");
  const rights = fr(
    "Chacun de vous peut désormais envoyer des briefs à l'autre. Vous déciderez d'accepter ou de refuser chaque message reçu avant de pouvoir le lire.",
  );
  const stranger = fr(
    "Vous ne reconnaissez pas cette adresse ? Vous pouvez refuser chacun de ses messages.",
  );
  const text = [
    greeting,
    "",
    confirmed,
    "",
    open,
    "",
    link,
    "",
    rights,
    "",
    stranger,
    "",
    footer,
    "",
  ].join("\n");
  const html = htmlPage(
    [greeting, confirmed, open],
    link,
    [rights, stranger],
    footer,
  );
  return { to: args.to, subject, text, html };
}

export interface SendPendingArgs {
  productName: string;
  // PUBLIC_BASE_URL: the only host a link of ours may point to.
  base: string;
  // The user whose Claude asked for the send.
  to: string;
}

// To the user when a send is held (UI-SPEC D33, P20). Fixed text: it carries no recipient, size,
// title, excerpt or name, because none of them is trusted or needed to send the person to the list.
// The one link is the list, not the item: the list is the entry point that Claude did not write.
export function buildSendPendingMail(args: SendPendingArgs): MailMessage {
  const link = `${args.base.replace(/\/+$/, "")}/envois-en-attente`;
  const greeting = "Bonjour,";
  const asked = fr(
    "Votre Claude a demandé un envoi après avoir lu un message reçu. Il ne part pas tant que vous ne l'avez pas confirmé.",
  );
  const open = fr(
    "Pour voir le destinataire et le texte exact, puis confirmer ou annuler, ouvrez cette page :",
  );
  const unexpected = fr(
    "Vous n'attendiez pas cet envoi ? Ouvrez la page et annulez-le, ou ignorez cet e-mail : rien ne partira.",
  );
  const footer = footerOf(args.productName);
  const text = [
    greeting,
    "",
    asked,
    "",
    open,
    "",
    link,
    "",
    unexpected,
    "",
    footer,
    "",
  ].join("\n");
  const html = htmlPage([greeting, asked, open], link, [unexpected], footer);
  return {
    to: args.to,
    subject: `Un envoi attend votre confirmation sur ${args.productName}`,
    text,
    html,
  };
}

export interface SkillWithdrawnArgs {
  productName: string;
  baseUrl: string;
  // The recipient who installed the skill.
  to: string;
  // The sender's verified address, as stored by the sign-in (never a name they chose).
  senderEmail: string;
  // When the skill was sent (the creation of its message), in milliseconds.
  sentAt: number;
  // The install of the recipient: the one link is its page.
  installId: string;
}

// To the person who installed a skill, when its sender withdrew it (UI-SPEC D146, decisions E8 and
// E11). Metadata only: the sender's verified address, the day it was sent and the link to the install
// page, never the name, the description or the text of the skill. The mail says honestly that the
// skill stays in their Claude until they deactivate it.
export function buildSkillWithdrawnMail(args: SkillWithdrawnArgs): MailMessage {
  const link = `${args.baseUrl.replace(/\/+$/, "")}/skills/${args.installId}`;
  const greeting = "Bonjour,";
  const withdrawn = fr(
    `${args.senderEmail} a retiré une skill envoyée le ${fmtDay(args.sentAt)}.`,
  );
  const stays = fr(
    `Si vous l'avez importée dans Claude, elle y reste : ${args.productName} ne peut pas la retirer de votre Claude.`,
  );
  const open = fr("Pour savoir laquelle et la désactiver :");
  const footer = footerOf(args.productName);
  const text = [
    greeting,
    "",
    withdrawn,
    "",
    stays,
    "",
    open,
    "",
    link,
    "",
    footer,
    "",
  ].join("\n");
  const html = htmlPage([greeting, withdrawn, stays, open], link, [], footer);
  return {
    to: args.to,
    subject: `Une skill reçue de ${args.senderEmail} a été retirée`,
    text,
    html,
  };
}
