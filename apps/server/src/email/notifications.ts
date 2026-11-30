// Notification e-mails of phase 3 (UI-SPEC P17). The mail says that something arrived and from
// which verified address, never what it says: no title, no excerpt, no display name (D14), one
// link on our own host, no image, no tracking. The text and the HTML part carry the same
// sentences. Builders take plain values and resolve nothing themselves.
import { fr } from "../ui/page.tsx";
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
