import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import {
  BRIEF_FIELD_LABELS,
  BRIEF_LIMITS,
  type Brief,
  type BriefRefusal,
  briefDigest,
  CANON_VERSION,
  canonicalBriefMarkdown,
  TEMPLATE_IDS,
  type TemplateId,
  validateBrief,
} from "@relay/shared";
import { z } from "zod";
import { resolveAccount } from "../../auth/account.ts";
import { INVITE_LIMITS, invitationsOpen } from "../../core/invite/config.ts";
import {
  type CreateOutcome,
  createInvitation,
  openForPair,
} from "../../core/invite/create.ts";
import {
  addressHmac,
  formatCode,
  inviteKeys,
  isAcceptableAddress,
  maskEmail,
  normalizeEmail,
} from "../../core/invite/crypto.ts";
import { dispatchNotification, readNotification } from "../../core/notify.ts";
import {
  fmtDuration,
  holdSend,
  logHoldRefusal,
  PENDING_TTL_MS,
  readTaint,
  TAINT_TTL_MS,
  type TaintCause,
} from "../../core/policy/egress.ts";
import {
  admitAndCommit,
  admitInvitationSend,
  type InvitationAdmitted,
  releaseInvitationSend,
} from "../../core/policy/limits.ts";
import { dispatchArrivalPush } from "../../core/push.ts";
import { MAX_CANDIDATES, safeLabel } from "../../core/resolve-contact.ts";
import {
  type BriefOptions,
  type PreparedSend,
  prepareSend,
  type SendResult,
} from "../../core/send-message.ts";
import { logEvent } from "../../log.ts";
import { safeDisplayName } from "../../read/display-name.ts";
import {
  invalidAddressText,
  invitationAcceptedAwaitingText,
  invitationCapText,
  invitationCreatedText,
  invitationExistsWithheldText,
  invitationHeldText,
  invitationPendingOtherText,
  invitationServiceLimitText,
  invitationsClosedText,
  ownAddressText,
} from "../../read/invite-text.ts";
import {
  capText,
  clockUtc,
  contactCandidateLine,
  holdRefusalText,
  OPTION_FOR_CONTACT_ONLY_TEXT,
  optionRefusalText,
  pendingResultLines,
  pendingResultText,
  RECEIPT_READ_ONCE_LINE,
  receiptActionsLine,
  receiptTemplateLine,
} from "../../read/model-text.ts";
import { keyringFromEnv } from "../../vault/vault.ts";
import {
  announceHeldSend,
  type EgressReady,
  type RelayToolContext,
  registerRelayTool,
  type ToolStep,
} from "../register.ts";

// The descriptions of the two inputs that send_message and send_brief_version share (plan 10-06):
// one text each, so that the two tools cannot drift apart.
export const TEMPLATE_INPUT_DESCRIPTION =
  "Identifiant d'un modèle de brief : passation, freelance ou integration. Les rubriques du modèle doivent ouvrir une ligne de chaque champ.";
export const ACTIONS_INPUT_DESCRIPTION =
  "Actions à suivre, une par élément, 10 au plus, 300 caractères chacune. Le destinataire peut les cocher sur le site et choisit seul s'il partage l'avancement.";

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
  // Phase 10 (plan 10-04, 10-UI-SPEC « Model-facing text »): three optional properties, additive.
  // The service checks the rules (the template headings, the action list, read once with actions)
  // and refuses with a sentence that names the rule; these bounds are coarse guards only: an action
  // of 300 code points is at most 600 UTF-16 units.
  template: z
    .enum(TEMPLATE_IDS)
    .describe(TEMPLATE_INPUT_DESCRIPTION)
    .optional(),
  read_once: z
    .boolean()
    .describe(
      "Brief à lecture unique : son texte est effacé après la première lecture par le destinataire, sur le site ou par son Claude. L'expéditeur ne peut pas le relire.",
    )
    .optional(),
  actions: z
    .array(z.string().max(600))
    .min(1)
    .max(10)
    .describe(ACTIONS_INPUT_DESCRIPTION)
    .optional(),
});

// Plan 06-07 (UI-SPEC « Tool description »): while invitations are open the tool also takes the
// address of someone who is not a contact yet. While they are closed none of this exists: the
// schemas, the description and the output below are the phase-5 ones, byte for byte.
const TO_EMAIL_DESCRIPTION =
  "Adresse e-mail du destinataire, s'il n'est pas encore un contact de l'utilisateur.";
const SendMessageInputWithAddressSchema = SendMessageInputSchema.extend({
  to_email: z.string().max(254).describe(TO_EMAIL_DESCRIPTION).optional(),
});

const INVITATION_DESCRIPTION_SENTENCE =
  " Le destinataire peut aussi être une adresse e-mail qui n'est pas encore un contact : une invitation contenant le brief est alors créée et le service renvoie un lien que l'utilisateur transmet lui-même ; le brief n'est remis qu'après confirmation du contact par l'utilisateur sur le site. Le service n'écrit pas à cette adresse.";

// The status « pending » is the held send (SEC-02): not an error, nothing was sent. The fields
// that only exist for a sent message are optional.
export const SendMessageOutputSchema = z.object({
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

// The flag-on variant (decision P16): the status « invitation » and its object; the receipt fields
// that only a sent or held message has become optional here only. The typed address is never a
// field: only the masked hint (indice). The link and the backup code exist only in the untainted
// « created » result.
const SendMessageInvitationOutputSchema = z.object({
  status: z.enum(["sent", "duplicate", "pending", "invitation"]),
  messageId: z.string().optional(),
  recipient: z
    .object({
      contactId: z.string(),
      email: z.string(),
      name: z.string().optional(),
    })
    .optional(),
  sizeChars: z.number().optional(),
  sizeBytes: z.number().optional(),
  sha256: z.string().optional(),
  sentAt: z.string().optional(),
  sendsTotal: z.number().optional(),
  confirmationUrl: z.string().optional(),
  expiresAt: z.string().optional(),
  invitation: z
    .object({
      outcome: z.enum(["created", "exists", "accepted_awaiting"]),
      indice: z.string(),
      sizeChars: z.number(),
      expiresAt: z.string(),
      link: z.string().optional(),
      backupCode: z.string().optional(),
    })
    .optional(),
});

// Every refusal is an isError result with one text item and no structuredContent: the SDK
// rewrites a structuredContent that fails the output schema, but lets an error pass untouched
// (research Pitfall 6). No refusal text carries a contact name or any text of the brief.
export function refusal(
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
export function briefRefusalText(refusal: BriefRefusal): string {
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

// What the receipt says about the options of the brief (plan 10-04): the stored options of the
// prepared send, which a repeat of the same call shares (the options are part of the derived id).
export interface ShownOptions {
  readOnce: boolean;
  template: TemplateId | null;
  actionCount: number;
}

export function shownOptions(prepared: PreparedSend): ShownOptions {
  const { content } = prepared;
  return {
    readOnce: prepared.options.readOnce,
    template: prepared.options.template,
    actionCount:
      content.kind === "brief" && content.actions ? content.actions.length : 0,
  };
}

// The receipt lines of the options, in the order of the UI-SPEC: nothing for a plain brief.
export function optionLines(shown: ShownOptions | undefined): string {
  if (shown === undefined) {
    return "";
  }
  const lines: string[] = [];
  if (shown.readOnce) {
    lines.push(RECEIPT_READ_ONCE_LINE);
  }
  if (shown.template !== null) {
    lines.push(receiptTemplateLine(shown.template));
  }
  if (shown.actionCount > 0) {
    lines.push(receiptActionsLine(shown.actionCount));
  }
  return lines.map((line) => ` ${line}`).join("");
}

// The answer to a send use case result, with its log lines. Shared by the refusals of the prepare
// step and by the commit and replay steps, so a wording or a log line exists once. `shown` carries
// the options the receipt names (a refusal of an option names the template the sender gave).
function renderSendResult(
  result: SendResult,
  ctx: RelayToolContext,
  shown?: ShownOptions,
): ToolStep {
  if (!result.ok) {
    if (result.reason === "invalid_option") {
      logEvent({ event: "message_send", sendOutcome: "refused_option" });
      return refusal(
        optionRefusalText(result.refusal, shown?.template ?? null),
      );
    }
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
      ? `Brief déjà envoyé à ${receipt.recipient.email} — identifiant ${receipt.messageId}, ${receipt.sizeChars} caractères, empreinte SHA-256 ${receipt.sha256}. ${count}${optionLines(shown)}`
      : `Brief envoyé à ${receipt.recipient.email} — identifiant ${receipt.messageId}, ${receipt.sizeChars} caractères, empreinte SHA-256 ${receipt.sha256}. ${count}${optionLines(shown)}`;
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
export function nameField(name: string | null | undefined): {
  name?: string;
} {
  const safe = safeDisplayName(name);
  return safe === null ? {} : { name: safe };
}

const SEND_FAILED_TEXT =
  "L'envoi a échoué de notre côté : rien n'a été envoyé.";

// The address path (plan 06-07, UI-SPEC D75): the typed address names no active contact of the
// sender. The order is the contract: (1) the flag; (2) the address rule and the sender's own
// address; (3) an invitation of this pair already claimed and not expired, tainted or not;
// (4) the taint gate, before anything that could return a link or a code (T-06-07): a tainted
// session gets the held send of the human confirmation, or « the invitation exists, link withheld »
// when a non-expired invitation is pending (plan 06-09, UI-SPEC D75); (5) an untainted session: already pending
// (replay or another brief) or created, under the caps. Whether an account exists for the address
// is never looked at (UI-SPEC D76, T-06-32): an existing account that is no contact, a removed
// ex-contact and a blocked person are answered exactly like an unknown address. Nothing is ever
// written to the address.
async function addressStep(
  ctx: RelayToolContext,
  account: { userId: string; name: string; email: string },
  typed: string,
  brief: Brief,
  hasOptions: boolean,
): Promise<ToolStep> {
  const { env } = ctx;
  if (!invitationsOpen(env)) {
    logEvent({ event: "invitation_create", inviteOutcome: "closed" });
    return refusal(
      invitationsClosedText(env.PRODUCT_NAME, env.PUBLIC_BASE_URL),
    );
  }
  // A template, read once or actions apply to a confirmed contact only (plan 10-04, T-10-14): the
  // invitation envelope of phase 6 carries none of them. Refused before anything is created, held
  // or looked up, tainted or not.
  if (hasOptions) {
    logEvent({ event: "message_send", sendOutcome: "refused_option" });
    return refusal(OPTION_FOR_CONTACT_ONLY_TEXT);
  }
  const address = isAcceptableAddress(typed);
  if (address === null) {
    logEvent({ event: "invitation_create", inviteOutcome: "invalid_address" });
    return refusal(invalidAddressText());
  }
  if (address === normalizeEmail(account.email)) {
    logEvent({ event: "invitation_create", inviteOutcome: "own_address" });
    return refusal(ownAddressText());
  }
  const keys = await inviteKeys(env.INVITATION_SECRET);
  const now = Date.now();
  const inviteeHmac = await addressHmac(keys.piiKey, address);
  const open = await openForPair(env.DB, account.userId, inviteeHmac, now);
  if (open?.state === "claimed") {
    logEvent({
      event: "invitation_create",
      inviteOutcome: "accepted_awaiting",
    });
    return acceptedAwaitingStep(env, open);
  }
  let taint: Awaited<ReturnType<typeof readTaint>>;
  try {
    taint = await readTaint(env.DB, account.userId, now);
  } catch {
    logEvent({ event: "message_send", sendOutcome: "failed" });
    return refusal(SEND_FAILED_TEXT, "taint_failed");
  }
  if (taint.tainted) {
    return heldAddressStep(ctx, {
      senderId: account.userId,
      address,
      inviteeHmac,
      brief,
      open,
      sourceSenderId: taint.sourceSenderId,
      cause: taint.cause,
    });
  }
  const canonical = canonicalBriefMarkdown(brief);
  const digest = await briefDigest(canonical);
  // One phase-4 send unit per invitation that is going to be created (SEND-05): a repeat or
  // another brief for a pending invitation takes none, and a unit taken for a call that created
  // nothing (a cap, a race lost to a twin, a failure) is given back.
  let admitted: InvitationAdmitted | null = null;
  if (!open) {
    const admission = await admitInvitationSend(env.DB, account.userId, now);
    if (!admission.ok) {
      logEvent({ event: "rate_limit", limitCode: admission.code });
      return refusal(
        capText(admission.code, { retryAt: admission.retryAt }),
        "limited",
      );
    }
    admitted = admission.admitted;
  }
  let created: CreateOutcome;
  try {
    created = await createInvitation(
      { db: env.DB, ring: await keyringFromEnv(env), keys, now },
      {
        senderId: account.userId,
        address,
        brief,
        canonical,
        digest,
        canonV: CANON_VERSION,
      },
    );
  } catch (error) {
    if (admitted) {
      await releaseInvitationSend(env.DB, admitted);
    }
    throw error;
  }
  if (admitted && created.outcome !== "created") {
    await releaseInvitationSend(env.DB, admitted);
  }
  logEvent({ event: "invitation_create", inviteOutcome: created.outcome });
  switch (created.outcome) {
    case "cap_day":
      return refusal(
        invitationCapText("limite_invitations_jour", {
          n: INVITE_LIMITS.perSenderPer24h,
          nextAt: created.nextAt,
        }),
        "limited",
      );
    case "cap_young":
      return refusal(
        invitationCapText("limite_invitations_nouveau_compte", {
          n: INVITE_LIMITS.perYoungSenderPer24h,
          nextAt: created.nextAt,
        }),
        "limited",
      );
    case "cap_open":
      return refusal(
        invitationCapText("limite_invitations_en_attente", {
          n: INVITE_LIMITS.maxOpenPerSender,
        }),
        "limited",
      );
    case "service":
      return refusal(invitationServiceLimitText(), "limited");
    default:
      break;
  }
  if (created.outcome === "accepted_awaiting") {
    return acceptedAwaitingStep(env, {
      claimed_at: created.claimedAt,
      invitee_hint: created.hint,
      size_chars: created.sizeChars,
      expires_at: created.expiresAt,
    });
  }
  const base = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
  if (created.outcome === "exists") {
    return refusal(
      invitationPendingOtherText({
        baseUrl: env.PUBLIC_BASE_URL,
        hint: created.hint,
        createdAt: created.createdAt,
        token: created.token,
        code: created.code,
      }),
    );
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
      // A replay is the same call again: the same text and the same structure (SEND-03).
      structuredContent: {
        status: "invitation" as const,
        invitation: {
          outcome: "created" as const,
          indice: created.hint,
          sizeChars: created.sizeChars,
          expiresAt: new Date(created.expiresAt).toISOString(),
          link: `${base}/i/${created.token}`,
          backupCode: formatCode(created.code),
        },
      },
    },
  };
}

// A tainted session names an address (plan 06-09, UI-SPEC D75, T-06-41). Nothing is created and
// nothing that could be a link or a code is returned, whatever the state of the address: an
// invitation that is already pending (any brief) is answered « exists, link withheld »; otherwise
// the send is held for the human like a phase-4 send, the typed address only inside its sealed
// payload, and the invitation is created (or found) when the person confirms on the web.
async function heldAddressStep(
  ctx: RelayToolContext,
  input: {
    senderId: string;
    address: string;
    inviteeHmac: string;
    brief: Brief;
    open: Awaited<ReturnType<typeof openForPair>>;
    sourceSenderId: string | null;
    // Why the session is held (plan 09-08): the reason line names a read or an installed skill.
    cause: TaintCause | null;
  },
): Promise<ToolStep> {
  const { env } = ctx;
  const { open } = input;
  const hint = open?.invitee_hint ?? maskEmail(input.address);
  if (open) {
    logEvent({ event: "invitation_create", inviteOutcome: "exists_withheld" });
    return {
      outcome: "ok",
      result: {
        content: [
          { type: "text" as const, text: invitationExistsWithheldText(hint) },
        ],
        structuredContent: {
          status: "invitation" as const,
          invitation: {
            outcome: "exists" as const,
            indice: hint,
            sizeChars: open.size_chars,
            expiresAt: new Date(open.expires_at).toISOString(),
          },
        },
      },
    };
  }
  const digest = await briefDigest(canonicalBriefMarkdown(input.brief));
  const hold = await holdSend(
    env.DB,
    await keyringFromEnv(env),
    {
      senderId: input.senderId,
      inviteeHmac: input.inviteeHmac,
      address: input.address,
      brief: input.brief,
      digest,
    },
    input.sourceSenderId,
    Date.now(),
  );
  if (hold.kind === "refused") {
    // A cap of the held sends, decided in D1: nothing was created and no slot is kept.
    logHoldRefusal(hold);
    return refusal(holdRefusalText(hold), "limited");
  }
  announceHeldSend(ctx, hold);
  logEvent({ event: "invitation_create", inviteOutcome: "held" });
  const base = env.PUBLIC_BASE_URL.replace(/\/+$/, "");
  return {
    outcome: hold.existing ? "held_existing" : "held",
    result: {
      content: [
        {
          type: "text" as const,
          text: invitationHeldText({
            base: pendingResultLines({
              taintWindow: fmtDuration(TAINT_TTL_MS),
              pendingTtl: fmtDuration(PENDING_TTL_MS),
              // Line 3 is rewritten by the invitation text: the typed address never reaches it.
              recipientEmail: "",
              existing: hold.existing,
              sameSender: false,
              ...(input.cause === null ? {} : { cause: input.cause }),
              sizeChars: digest.sizeChars,
              base,
              pendingId: hold.pendingId,
              expiresAtHHMM: clockUtc(hold.expiresAt),
            }),
            hint,
            sizeChars: digest.sizeChars,
          }),
        },
      ],
      structuredContent: {
        status: "pending" as const,
        sizeChars: digest.sizeChars,
        sizeBytes: digest.sizeBytes,
        sha256: digest.sha256,
        confirmationUrl: `${base}/confirmer/${hold.pendingId}`,
        expiresAt: new Date(hold.expiresAt).toISOString(),
      },
    },
  };
}

// The invitee accepted and the sender has not confirmed: no link, no code, one URL, an answer that
// is the same whether the session is tainted or not.
function acceptedAwaitingStep(
  env: Env,
  row: {
    claimed_at: number | null;
    invitee_hint: string | null;
    size_chars: number;
    expires_at: number;
  },
): ToolStep {
  return {
    outcome: "ok",
    result: {
      content: [
        {
          type: "text" as const,
          text: invitationAcceptedAwaitingText({
            baseUrl: env.PUBLIC_BASE_URL,
            claimedAt: row.claimed_at ?? 0,
          }),
        },
      ],
      structuredContent: {
        status: "invitation" as const,
        invitation: {
          outcome: "accepted_awaiting" as const,
          indice: row.invitee_hint ?? "",
          sizeChars: row.size_chars,
          expiresAt: new Date(row.expires_at).toISOString(),
        },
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
  // The surface depends on the flag (plan 06-07): closed is the phase-5 surface untouched.
  const open = invitationsOpen(ctx.env);
  registerRelayTool(server, ctx, {
    name: "send_message",
    title: "Envoyer un brief",
    description: `Envoie un brief structuré (objectif, contexte, décisions, contraintes, questions ouvertes) à un contact confirmé de l'utilisateur. Le destinataire l'accepte ou le refuse sur une page web avant de pouvoir le lire. Après la lecture d'un message reçu, l'envoi est mis en attente jusqu'à confirmation de l'utilisateur sur une page web.${open ? INVITATION_DESCRIPTION_SENTENCE : ""}`,
    // The closed schema has no to_email: the cast keeps one argument type, to_email is read only
    // when the flag is open.
    inputSchema: (open
      ? SendMessageInputWithAddressSchema
      : SendMessageInputSchema) as unknown as typeof SendMessageInputWithAddressSchema,
    outputSchema: open
      ? SendMessageInvitationOutputSchema
      : SendMessageOutputSchema,
    annotations: {
      title: "Envoyer un brief",
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: true,
    },
    effect: "egress",
    // Held only after a read (T-04-03): unchanged by quick task M1.
    holdPolicy: "after-read",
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
      // Open invitations: to_email, when given, is the recipient and « to » is not read; else « to »
      // is the recipient, and an address in it is an address.
      const typedAddress =
        invitationsOpen(env) && args.to_email !== undefined
          ? args.to_email
          : undefined;
      const recipient = typedAddress ?? args.to;
      // The options of the brief (phase 10): absent means the phase-3 brief, byte for byte.
      const options: BriefOptions = {
        readOnce: args.read_once === true,
        template: args.template ?? null,
      };
      const hasOptions =
        options.readOnce ||
        options.template !== null ||
        args.actions !== undefined;
      let prepared: Awaited<ReturnType<typeof prepareSend>>;
      try {
        prepared = await prepareSend(
          { db: env.DB, ring, senderId: account.userId },
          {
            to: recipient,
            brief,
            ...(args.actions === undefined ? {} : { actions: args.actions }),
            options,
            idempotencyKey: args.idempotency_key,
          },
        );
      } catch {
        // Never echoed: an internal error can carry request data.
        logEvent({ event: "message_send", sendOutcome: "failed" });
        return { refusal: refusal(SEND_FAILED_TEXT, "failed") };
      }
      if (!prepared.ok) {
        // No contact matches and the recipient looks like an address: the invitation path. A
        // contact's address never gets here (it resolves and takes the phase-3 path unchanged).
        if (
          prepared.reason === "unknown_recipient" &&
          (typedAddress !== undefined || args.to.includes("@"))
        ) {
          try {
            return {
              refusal: await addressStep(
                ctx,
                account,
                typedAddress ?? args.to,
                checked.brief,
                hasOptions,
              ),
            };
          } catch {
            // Never echoed: an internal error can carry request data.
            logEvent({ event: "message_send", sendOutcome: "failed" });
            return { refusal: refusal(SEND_FAILED_TEXT, "failed") };
          }
        }
        return {
          refusal: renderSendResult(prepared, ctx, {
            readOnce: options.readOnce,
            template: options.template,
            actionCount: 0,
          }),
        };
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
        shownOptions(ready.prepared),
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
              ...(hold.cause === undefined ? {} : { cause: hold.cause }),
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
      return renderSendResult(
        outcome.result,
        ctx,
        shownOptions(ready.prepared),
      );
    },
  });
}
