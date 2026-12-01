// The one switch every invitation surface reads (plan 06-01, decisions P7, P8, P13).
//
// Owner decision of 2026-11-30: invitations stay closed in production until the legal review is
// done. The switch is fail-closed: invitationsOpen is true only when INVITATIONS_ENABLED is exactly
// "true" AND both legal values (LEGAL_RESPONSABLE, LEGAL_CONTACT_RGPD) are filled and resolved.
// Any other value, an empty legal value or a left-over « {placeholder} » keeps every surface in the
// flag-off behaviour. The numbers of INVITE_LIMITS are the single place the caps and the retention
// windows live; no other file repeats them.

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const INVITE_LIMITS = {
  // Validity of a link, and the grace after which the row itself is deleted (delete at 21 days).
  linkTtlMs: 14 * DAY_MS,
  purgeGraceMs: 7 * DAY_MS,
  // The rolling window of the per-sender cap (and the duration the sender's counter names).
  rollingWindowMs: DAY_MS,
  // Per sender, rolling 24 hours; an account younger than youngAccountMs gets the smaller cap.
  perSenderPer24h: 10,
  perYoungSenderPer24h: 3,
  youngAccountMs: DAY_MS,
  // Pending or claimed invitations one sender may hold at once.
  maxOpenPerSender: 25,
  // Distinct other senders who may invite one address within 24 hours (the next ones are inert).
  perInviteeOtherSendersPer24h: 2,
  // Service-wide creations per hour (the breaker, answered as the service limit).
  globalPerHour: 200,
  // Reports against one sender within reportWindowMs that suspend the sender's invitations.
  reportsToSuspend: 3,
  reportWindowMs: 30 * DAY_MS,
  reportRetentionMs: 90 * DAY_MS,
  // Sign-in codes sent for one invitation, and requests per minute per IP on the invitee routes.
  maxOtpSends: 5,
  ipPerMinute: 10,
} as const;

export type InvitationConfigProblem = "flag_off" | "legal_unresolved";

type InvitationEnv = Pick<
  Env,
  "INVITATIONS_ENABLED" | "LEGAL_RESPONSABLE" | "LEGAL_CONTACT_RGPD"
>;

// The two values the privacy notice names. Trimmed; an absent binding reads as empty.
export function legalValues(env: Partial<InvitationEnv>): {
  responsable: string;
  contactRgpd: string;
} {
  return {
    responsable: (env.LEGAL_RESPONSABLE ?? "").trim(),
    contactRgpd: (env.LEGAL_CONTACT_RGPD ?? "").trim(),
  };
}

// A legal value is resolved when it is filled and holds no « { » (an unreplaced {PLACEHOLDER}).
function resolved(value: string): boolean {
  return value !== "" && !value.includes("{");
}

// What keeps invitations closed, in a stable order (flag_off, then legal_unresolved); empty when
// they are open. Both are reported independently: production reads both while the flag is off and
// the legal values are still empty. The caller logs one `invitation_config` line naming the class
// (never a value).
export function invitationConfigProblems(
  env: Partial<InvitationEnv>,
): readonly InvitationConfigProblem[] {
  const problems: InvitationConfigProblem[] = [];
  if (env.INVITATIONS_ENABLED !== "true") {
    problems.push("flag_off");
  }
  const { responsable, contactRgpd } = legalValues(env);
  if (!(resolved(responsable) && resolved(contactRgpd))) {
    problems.push("legal_unresolved");
  }
  return problems;
}

export function invitationsOpen(env: Partial<InvitationEnv>): boolean {
  return invitationConfigProblems(env).length === 0;
}
