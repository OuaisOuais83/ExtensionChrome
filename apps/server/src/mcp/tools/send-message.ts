import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import {
  BRIEF_FIELD_LABELS,
  BRIEF_LIMITS,
  type Brief,
  type BriefRefusal,
  briefDigest,
  CANON_VERSION,
  canonicalBriefMarkdown,
  validateBrief,
} from "@relay/shared";
import { z } from "zod";
import { resolveAccount } from "../../auth/account.ts";
import { invitationsOpen } from "../../core/invite/config.ts";
import { createInvitation } from "../../core/invite/create.ts";
import { inviteKeys, isAcceptableAddress } from "../../core/invite/crypto.ts";
import { dispatchNotification, readNotification } from "../../core/notify.ts";
import {
  fmtDuration,
  PENDING_TTL_MS,
  readTaint,
  TAINT_TTL_MS,
} from "../../core/policy/egress.ts";
import { admitAndCommit } from "../../core/policy/limits.ts";
import { dispatchArrivalPush } from "../../core/push.ts";
import { MAX_CANDIDATES, safeLabel } from "../../core/resolve-contact.ts";
import { prepareSend, type SendResult } from "../../core/send-message.ts";
import { logEvent } from "../../log.ts";
import { safeDisplayName } from "../../read/display-name.ts";
import {
  INVITATION_WITHHELD_TEXT,
  invitationCreatedText,
  invitationsClosedText,
} from "../../read/invite-text.ts";
import {
  capText,
  clockUtc,
  contactCandidateLine,
  pendingResultText,
} from "../../read/model-text.ts";
import { keyringFromEnv } from "../../vault/vault.ts";
import {
  type EgressReady,
  type RelayToolContext,
  registerRelayTool,
  type ToolStep,
} from "../register.ts";

// The exact rule of a brief is validateBrief (code points, control characters, single-line
// title). The bounds below are coarse guards only: twice the code-point bound in UTF-16 units,
// so that a valid emoji-heavy brief is never cut here and every finer refusal is a readable
// French sentence from the handler.
const SendMessageInputSchema = z.object({
  to: z.string().min(2).max(80),
  title: z.string().max(BRIEF_LIMITS.title.max * 2),
  objective: z.string().max(BRIEF_LIMITS.objective.max * 2),
  context: z.string().max(BRIEF_LIMITS.context.max * 2),
  decisions: z.string().max(BRIEF_LIMITS.decisions.max * 2),
  constraints: z.string().max(BRIEF_LIMITS.constraints.max * 2),
  open_questions: z.string().max(BRIEF_LIMITS.openQuestions.max * 2),
  idempotency_key: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/)
    .optional(),
});

// The status « pending » is the held send (SEC-02): not an error, nothing was sent. The fields
// that only exist for a sent message are optional.
const SendMessageOutputSchema = z.object({
  status: z.enum(["sent", "duplicate", "pending"]),
  messageId: z.string().optional(),
  recipient: z.object({
    contactId: z.string(),
    email: z.string(),
    name: z.string().optional(),
  }),
  sizeChars: z.number(),
  sizeBytes: z.number(),
  sha256: z.string(),
  sentAt: z.string().optional(),
  sendsTotal: z.number().optional(),
  confirmationUrl: z.string().optional(),
  expiresAt: z.string().optional(),
});

// Every refusal is an isError result with one text item and no structuredContent: the SDK
// rewrites a structuredContent that fails the output schema, but lets an error pass untouched
// (research Pitfall 6). No refusal text carries a contact name or any text of the brief.
function refusal(
  text: string,
  outcome: ToolStep["outcome"] = "refused",
): ToolStep {
  return {
    outcome,
    result: {
      isError: true as const,
      content: [{ type: "text" as const, text }],
    },
  };
}

// U+00A0 between thousands (French typography for new strings, like fr() in the UI).
function fmt(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
}

// One fixed sentence per refusal: it names the field and the rule, never a submitted value.
function briefRefusalText(refusal: BriefRefusal): string {
  if (refusal.field === "total") {
    return `Brief refusé : l'ensemble dépasse ${fmt(BRIEF_LIMITS.bodyTotal)} caractères. Rien n'a été envoyé.`;
  }
  const label = BRIEF_FIELD_LABELS[refusal.field];
  const limits = BRIEF_LIMITS[refusal.field];
  const reasons: Record<BriefRefusal["reason"], string> = {
    empty: "est vide",
    too_short: `est trop court (minimum ${fmt(limits.min)} caractères)`,
    too_long: `dépasse ${fmt(limits.max)} caractères`,
    multiline: "doit tenir sur une ligne",
    control_character: "contient un caractère de contrôle",
    malformed_unicode: "contient un caractère Unicode invalide",
  };
  return `Brief refusé : le champ ${label} ${reasons[refusal.reason]}. Rien n'a été envoyé.`;
}

// The answer to a send use case result, with its log lines. Shared by the refusals of the prepare
// step and by the commit and replay steps, so a wording or a log line exists once.
function renderSendResult(result: SendResult, ctx: RelayToolContext): ToolStep {
  if (!result.ok) {
    if (result.reason === "invalid") {
      logEvent({ event: "message_send", sendOutcome: "refused_invalid" });
      return refusal(briefRefusalText(result.refusal));
    }
    if (result.reason === "unknown_recipient") {
      logEvent({ event: "message_send", sendOutcome: "refused_unknown" });
      return refusal(
        "Aucun contact confirmé ne correspond à ce destinataire : rien n'a été envoyé.",
      );
    }
    if (result.reason === "ambiguous") {
      logEvent({ event: "message_send", sendOutcome: "refused_ambiguous" });
      // Names go through safeDisplayName inside the labelled phrase; at most MAX_CANDIDATES lines.
      return refusal(
        [
          "Plusieurs contacts correspondent à ce destinataire : rien n'a été envoyé. Candidats :",
          ...result.candidates.map(contactCandidateLine),
        ].join("\n"),
      );
    }
    if (result.reason === "waiting_cap") {
      // The use case reports it only when called without admitAndCommit; same text either way.
      logEvent({
        event: "rate_limit",
        limitCode: "limite_en_attente_destinataire",
      });
      return refusal(capText("limite_en_attente_destinataire"), "limited");
    }
    if (result.reason === "too_many") {
      logEvent({ event: "message_send", sendOutcome: "refused_ambiguous" });
      return refusal(
        `Plus de ${MAX_CANDIDATES} contacts correspondent à ce destinataire : rien n'a été envoyé. Précisez le nom ou l'adresse e-mail.`,
      );
    }
    logEvent({ event: "message_send", sendOutcome: "refused_conflict" });
    return refusal(
      "Cette clé d'idempotence a déjà servi pour un autre brief : rien n'a été envoyé.",
    );
  }
  logEvent({ event: "message_send", sendOutcome: result.status });
  // The e-mail is a courtesy: dispatched after the answer, never awaited, never able to
  // change it. A row already sent or suppressed (a repeat) is left alone.
  const { notification } = result;
  if (notification?.state === "pending") {
    logEvent({
      event: "notification",
      notifyKind: "message_received",
      notifyOutcome: "queued",
    });
    ctx.waitUntil(dispatchNotification(ctx.env, notification.id));
  } else if (notification?.state === "suppressed" && result.status === "sent") {
    logEvent({
      event: "notification",
      notifyKind: "message_received",
      notifyOutcome: "suppressed",
    });
  }
  // The browser notice is independent of the e-mail row (which can be throttled): one best-effort
  // attempt per subscription, only for a send that created the message (never a repeat).
  if (result.status === "sent") {
    ctx.waitUntil(dispatchArrivalPush(ctx.env, result.receipt.messageId));
  }
  const { receipt } = result;
  const count = `Envois effectués : ${fmt(receipt.sendsTotal)}.`;
  const sentence =
    result.status === "duplicate"
      ? `Brief déjà envoyé à ${receipt.recipient.email} — identifiant ${receipt.messageId}, ${receipt.sizeChars} caractères, empreinte SHA-256 ${receipt.sha256}. ${count}`
      : `Brief envoyé à ${receipt.recipient.email} — identifiant ${receipt.messageId}, ${receipt.sizeChars} caractères, empreinte SHA-256 ${receipt.sha256}. ${count}`;
  return {
    outcome: result.status === "duplicate" ? "replayed" : "ok",
    result: {
      content: [{ type: "text" as const, text: sentence }],
      structuredContent: {
        status: result.status,
        ...receipt,
        recipient: {
          contactId: receipt.recipient.contactId,
          email: receipt.recipient.email,
          ...nameField(receipt.recipient.name),
        },
      },
    },
  };
}

// A display name is third-party text: it is a structured field only when it passes the filter
// (UI-SPEC D29); otherwise the field is absent.
function nameField(name: string | null | undefined): { name?: string } {
  const safe = safeDisplayName(name);
  return safe === null ? {} : { name: safe };
}

const SEND_FAILED_TEXT =
  "L'envoi a échoué de notre côté : rien n'a été envoyé.";

// An account already exists for this (normalised) address. Better Auth stores addresses lower case.
async function hasAccount(db: D1Database, address: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT 1 AS found FROM "user" WHERE "email" = ?1 LIMIT 1')
    .bind(address)
    .first<{ found: number }>();
  return row !== null;
}

// The address path (plan 06-03, UI-SPEC D75): `to` holds an « @ » and names no contact. The
// order is the contract: the flag, then the address rule, then the taint gate, and only then
// anything that could return a link or a code. A tainted session never receives either (T-06-07);
// plan 06-09 turns that refusal into a held send for the human. Nothing is written to the address.
async function addressStep(
  ctx: RelayToolContext,
  account: { userId: string; name: string },
  to: string,
  brief: Brief,
): Promise<ToolStep> {
  const { env } = ctx;
  if (!invitationsOpen(env)) {
    logEvent({ event: "invitation_create", inviteOutcome: "closed" });
    return refusal(
      invitationsClosedText(env.PRODUCT_NAME, env.PUBLIC_BASE_URL),
    );
  }
  const address = isAcceptableAddress(to);
  if (address === null || (await hasAccount(env.DB, address))) {
    // Until plan 06-07 words the address refusals and treats an existing account that is no
    // contact as a stranger (UI-SPEC D76), the phase-3 unknown-recipient answer stays for both.
    return renderSendResult({ ok: false, reason: "unknown_recipient" }, ctx);
  }
  const now = Date.now();
  let tainted: boolean;
  try {
    tainted = (await readTaint(env.DB, account.userId, now)).tainted;
  } catch {
    logEvent({ event: "message_send", sendOutcome: "failed" });
    return refusal(SEND_FAILED_TEXT, "taint_failed");
  }
  if (tainted) {
    logEvent({ event: "invitation_create", inviteOutcome: "held" });
    return refusal(INVITATION_WITHHELD_TEXT);
  }
  const canonical = canonicalBriefMarkdown(brief);
  const digest = await briefDigest(canonical);
  const created = await createInvitation(
    {
      db: env.DB,
      ring: await keyringFromEnv(env),
      keys: await inviteKeys(env.INVITATION_SECRET),
      now,
    },
    {
      senderId: account.userId,
      address,
      brief,
      canonical,
      digest,
      canonV: CANON_VERSION,
    },
  );
  logEvent({ event: "invitation_create", inviteOutcome: created.outcome });
  if (created.outcome === "exists" || created.outcome === "accepted_awaiting") {
    // Until plan 06-07 words them, the cases that hold no new link answer without any.
    return refusal(INVITATION_WITHHELD_TEXT);
  }
  return {
    outcome: created.outcome === "replay" ? "replayed" : "ok",
    result: {
      content: [
        {
          type: "text" as const,
          text: invitationCreatedText({
            productName: env.PRODUCT_NAME,
            baseUrl: env.PUBLIC_BASE_URL,
            hint: created.hint,
            sizeChars: created.sizeChars,
            expiresAt: created.expiresAt,
            token: created.token,
            code: created.code,
            senderName: safeLabel(account.name),
          }),
        },
      ],
      // Fits the phase-5 output schema until plan 06-07 widens it: nothing was sent (« pending »),
      // the « recipient » is the invitation and its masked hint, never the address.
      structuredContent: {
        status: "pending" as const,
        recipient: { contactId: created.invitationId, email: created.hint },
        sizeChars: digest.sizeChars,
        sizeBytes: digest.sizeBytes,
        sha256: digest.sha256,
        expiresAt: new Date(created.expiresAt).toISOString(),
      },
    },
  };
}

// Write tool, effect egress. A thin adapter over the sendMessage use case: the four steps below
// word the answer, and the wrapper (register.ts) alone decides which one runs. The send is never
// committed from here without the wrapper having read the taint (SEC-02, T-04-24).
export function registerSendMessageTool(
  server: McpServer,
  ctx: RelayToolContext,
): void {
  registerRelayTool(server, ctx, {
    name: "send_message",
    title: "Envoyer un brief",
    description:
      "Envoie un brief structuré (objectif, contexte, décisions, contraintes, questions ouvertes) à un contact confirmé de l'utilisateur. Le destinataire l'accepte ou le refuse sur une page web avant de pouvoir le lire. Après la lecture d'un message reçu, l'envoi est mis en attente jusqu'à confirmation de l'utilisateur sur une page web.",
    inputSchema: SendMessageInputSchema,
    outputSchema: SendMessageOutputSchema,
    annotations: {
      title: "Envoyer un brief",
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: true,
    },
    effect: "egress",
    // Never echoed: an internal error can carry request data.
    failureText: SEND_FAILED_TEXT,
    onFailure: () => {
      logEvent({ event: "message_send", sendOutcome: "failed" });
    },

    prepare: async (args, { props, env }) => {
      const account = await resolveAccount(env.DB, props.userId);
      if (!account) {
        logEvent({ event: "message_send", sendOutcome: "refused_account" });
        return { refusal: refusal("Compte inconnu : reconnectez ce Claude.") };
      }
      const brief = {
        title: args.title,
        objective: args.objective,
        context: args.context,
        decisions: args.decisions,
        constraints: args.constraints,
        openQuestions: args.open_questions,
      };
      const checked = validateBrief(brief);
      if (!checked.ok) {
        logEvent({ event: "message_send", sendOutcome: "refused_invalid" });
        return {
          refusal: refusal(briefRefusalText(checked.refusal)),
        };
      }
      let ring: Awaited<ReturnType<typeof keyringFromEnv>>;
      try {
        ring = await keyringFromEnv(env);
      } catch {
        logEvent({ event: "message_send", sendOutcome: "failed" });
        return {
          refusal: refusal(
            "L'envoi est indisponible pour le moment : rien n'a été envoyé.",
            "failed",
          ),
        };
      }
      let prepared: Awaited<ReturnType<typeof prepareSend>>;
      try {
        prepared = await prepareSend(
          { db: env.DB, ring, senderId: account.userId },
          { to: args.to, brief, idempotencyKey: args.idempotency_key },
        );
      } catch {
        // Never echoed: an internal error can carry request data.
        logEvent({ event: "message_send", sendOutcome: "failed" });
        return { refusal: refusal(SEND_FAILED_TEXT, "failed") };
      }
      if (!prepared.ok) {
        // No contact matches and the recipient looks like an address: the invitation path. A
        // contact's address never gets here (it resolves and takes the phase-3 path unchanged).
        if (prepared.reason === "unknown_recipient" && args.to.includes("@")) {
          try {
            return {
              refusal: await addressStep(ctx, account, args.to, checked.brief),
            };
          } catch {
            // Never echoed: an internal error can carry request data.
            logEvent({ event: "message_send", sendOutcome: "failed" });
            return { refusal: refusal(SEND_FAILED_TEXT, "failed") };
          }
        }
        return { refusal: renderSendResult(prepared, ctx) };
      }
      return { ready: { prepared: prepared.prepared, ring } };
    },

    // A repeat is no new egress: it works while tainted and consumes nothing.
    replay: async (ready, { env }) => {
      const existing = ready.prepared.existing;
      if (!existing) {
        throw new Error("replay_without_receipt");
      }
      const notification = await readNotification(
        env.DB,
        "message_received",
        existing.messageId,
      );
      return renderSendResult(
        { ok: true, status: "duplicate", receipt: existing, notification },
        ctx,
      ).result;
    },

    // After a read the send is held for the human, never committed (T-04-03).
    held: async (ready, hold, { env }): Promise<CallToolResult> => {
      const { prepared } = ready;
      const base = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
      return {
        content: [
          {
            type: "text" as const,
            text: pendingResultText({
              taintWindow: fmtDuration(TAINT_TTL_MS),
              pendingTtl: fmtDuration(PENDING_TTL_MS),
              recipientEmail: prepared.recipient.email,
              recipientName: prepared.recipient.name,
              existing: hold.existing,
              sameSender: hold.sameSender,
              sizeChars: prepared.digest.sizeChars,
              base,
              pendingId: hold.pendingId,
              expiresAtHHMM: clockUtc(hold.expiresAt),
            }),
          },
        ],
        structuredContent: {
          status: "pending" as const,
          recipient: {
            contactId: prepared.recipient.contactId,
            email: prepared.recipient.email,
            ...nameField(prepared.recipient.name),
          },
          sizeChars: prepared.digest.sizeChars,
          sizeBytes: prepared.digest.sizeBytes,
          sha256: prepared.digest.sha256,
          confirmationUrl: `${base}/confirmer/${hold.pendingId}`,
          expiresAt: new Date(hold.expiresAt).toISOString(),
        },
      };
    },

    // The commit goes through the caps: slots taken before the write, given back when nothing
    // left, a refusal that writes nothing (SEND-05).
    commit: async (ready: EgressReady, { env }) => {
      let outcome: Awaited<ReturnType<typeof admitAndCommit>>;
      try {
        outcome = await admitAndCommit(
          { db: env.DB, ring: ready.ring, senderId: ready.prepared.senderId },
          ready.prepared,
        );
      } catch {
        // Never echoed: an internal error can carry request data.
        logEvent({ event: "message_send", sendOutcome: "failed" });
        return refusal(SEND_FAILED_TEXT, "failed");
      }
      if (outcome.kind === "limited") {
        return refusal(
          capText(outcome.code, { retryAt: outcome.retryAt }),
          "limited",
        );
      }
      return renderSendResult(outcome.result, ctx);
    },
  });
}
