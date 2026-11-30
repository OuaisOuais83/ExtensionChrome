// Outgoing e-mail: one interface, three transports chosen by EMAIL_TRANSPORT, and the only
// message of phase 2, the sign-in code. The selection fails closed: the test and dev-mailbox
// transports never run on a deployed host, an unknown value never falls back to anything.
import type { AuthMailer } from "../auth/create-auth.ts";
import { logEvent } from "../log.ts";
import { fr } from "../ui/page.tsx";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  // Lets the provider absorb a repeated send of the same notification (resend transport only).
  idempotencyKey?: string;
}

export type EmailTransport = "resend" | "dev-mailbox" | "test";

export interface EmailSender {
  readonly transport: EmailTransport;
  send(message: MailMessage): Promise<void>;
}

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const LOCAL_BASE = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/;

function isLocalBase(env: Env): boolean {
  return LOCAL_BASE.test(env.PUBLIC_BASE_URL.replace(/\/+$/, ""));
}

// The Worker under test and the test file share the isolate's global object, so a plain array
// stored there is the outbox both sides see.
function outbox(): MailMessage[] {
  const store = globalThis as unknown as Record<symbol, MailMessage[]>;
  const key = Symbol.for("relay.test-outbox");
  store[key] ??= [];
  return store[key];
}

export function testOutbox(): MailMessage[] {
  return outbox();
}

function testSender(): EmailSender {
  return {
    transport: "test",
    async send(message) {
      outbox().push(message);
    },
  };
}

// Local only: codes are kept in a table that no migration creates, so it only exists where this
// transport ran. `wrangler d1 execute --local` reads it for the smoke run.
function devMailboxSender(db: D1Database): EmailSender {
  return {
    transport: "dev-mailbox",
    async send(message) {
      await db
        .prepare(
          "CREATE TABLE IF NOT EXISTS dev_mailbox (id INTEGER PRIMARY KEY AUTOINCREMENT, to_address TEXT NOT NULL, subject TEXT NOT NULL, text_body TEXT NOT NULL, created_at INTEGER NOT NULL) STRICT",
        )
        .run();
      await db
        .prepare(
          "INSERT INTO dev_mailbox (to_address, subject, text_body, created_at) VALUES (?1, ?2, ?3, ?4)",
        )
        .bind(message.to, message.subject, message.text, Date.now())
        .run();
    },
  };
}

// Never includes the provider's answer in the error: it can echo the address or the content.
function resendSender(apiKey: string, from: string): EmailSender {
  return {
    transport: "resend",
    async send(message) {
      let response: Response;
      try {
        response = await fetch(RESEND_ENDPOINT, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            ...(message.idempotencyKey
              ? { "Idempotency-Key": message.idempotencyKey }
              : {}),
          },
          body: JSON.stringify({
            from,
            to: [message.to],
            subject: message.subject,
            text: message.text,
            html: message.html,
          }),
        });
      } catch {
        throw new Error("email_send_failed");
      }
      if (!response.ok) {
        throw new Error("email_send_failed");
      }
    },
  };
}

export function selectSender(env: Env): EmailSender {
  switch (env.EMAIL_TRANSPORT) {
    case "test":
      if (!isLocalBase(env)) {
        throw new Error("email_transport_not_local");
      }
      return testSender();
    case "dev-mailbox":
      if (!isLocalBase(env)) {
        throw new Error("email_transport_not_local");
      }
      return devMailboxSender(env.DB);
    case "resend":
      if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
        throw new Error("email_transport_unconfigured");
      }
      return resendSender(env.RESEND_API_KEY, env.EMAIL_FROM);
    default:
      throw new Error("email_transport_invalid");
  }
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

// UI-SPEC "Text that is not HTML": a fixed subject (digits and the product name only), a plain
// text part and an HTML part with the same sentences. The HTML part has inline light-theme
// colours, system fonts, no image, no link, no tracking.
export function buildSignInMail(
  productName: string,
  to: string,
  code: string,
): MailMessage {
  const subject = `${code} est votre code de connexion ${productName}`;
  const lines = {
    greeting: "Bonjour,",
    intro: `Voici votre code de connexion à ${productName} :`,
    validity:
      "Il est valable 10 minutes. Saisissez-le sur la page de connexion.",
    ignore:
      "Vous n'avez pas demandé ce code ? Ignorez cet e-mail, rien ne se passera.",
    footer: fr(
      `${productName} fonctionne avec Claude ; ce service n'est pas affilié à Anthropic.`,
    ),
  };
  const text = [
    lines.greeting,
    "",
    fr(lines.intro),
    "",
    code,
    "",
    lines.validity,
    fr(lines.ignore),
    "",
    lines.footer,
    "",
  ].join("\n");
  const font =
    "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const html = [
    "<!doctype html>",
    '<html lang="fr"><head><meta charset="utf-8"></head>',
    `<body style="margin:0;padding:24px;background:#F1F6F6;color:#101818;${font};font-size:16px;line-height:1.5">`,
    `<p style="margin:0 0 16px">${escapeHtml(lines.greeting)}</p>`,
    `<p style="margin:0 0 16px">${escapeHtml(fr(lines.intro))}</p>`,
    `<p style="margin:0 0 16px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:28px;font-weight:700;letter-spacing:6px">${escapeHtml(code)}</p>`,
    `<p style="margin:0 0 16px">${escapeHtml(lines.validity)}</p>`,
    `<p style="margin:0 0 16px">${escapeHtml(fr(lines.ignore))}</p>`,
    `<p style="margin:24px 0 0;font-size:14px;color:#4B5554">${escapeHtml(lines.footer)}</p>`,
    "</body></html>",
  ].join("");
  return { to, subject, text, html };
}

// Resolves the sender at send time: a misconfigured transport then surfaces as the French
// send-failure page and a 502, not as a crash of the request. Logs transport and status only,
// never the address.
export function mailerFor(env: Env): AuthMailer {
  return {
    async sendSignInCode(to, code) {
      let transport: EmailTransport | undefined;
      try {
        const sender = selectSender(env);
        transport = sender.transport;
        await sender.send(buildSignInMail(env.PRODUCT_NAME, to, code));
      } catch {
        logEvent({
          event: "email_send",
          emailTransport: transport,
          status: 502,
        });
        throw new Error("email_send_failed");
      }
      logEvent({ event: "email_send", emailTransport: transport, status: 200 });
    },
  };
}

// Better Auth awaits the sender but swallows its error (it only logs it) and still answers
// 200, so the route cannot learn about a failed send from the response. This wrapper records
// the outcome per request: the route answers 502 unless a send was actually delivered.
export function trackedMailer(env: Env): {
  mailer: AuthMailer;
  delivered(): boolean;
} {
  const inner = mailerFor(env);
  let delivered = false;
  return {
    mailer: {
      async sendSignInCode(to, code) {
        delivered = false;
        await inner.sendSignInCode(to, code);
        delivered = true;
      },
    },
    delivered: () => delivered,
  };
}
