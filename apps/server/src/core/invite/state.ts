// The sender-facing state of an invitation (plan 06-08, UI-SPEC D74, D76, D77, B4). The single home
// of the read-time rule for invitations: a pending or claimed invitation whose expires_at has passed
// is expired on every surface at that very second, whether or not the hourly run has aligned the
// stored row (that run only aligns storage and erases bytes). Every sender-facing page and list
// goes through effectiveInvitationState and senderFacingState, never through the stored column.
//
// What the sender must never learn is decided here and nowhere else: an inert invitation (an
// address that opted out or that two other senders already invited) and a silenced claim (the
// sender had blocked the claimer) read as pending, then expired; a report reads exactly like a
// refusal. The sender's own words stay honest: only a retire reads as retired, only the sender's
// own refusal of a request reads as not confirmed.
import type { IconName, TagVariant } from "../../ui/components.tsx";

export const INVITATION_STATES = [
  "pending",
  "claimed",
  "confirmed",
  "declined",
  "reported",
  "sender_declined",
  "revoked",
  "expired",
] as const;

export type InvitationState = (typeof INVITATION_STATES)[number];

// The stored state, or « expired » for a pending or claimed row whose time ran out.
export function effectiveInvitationState(
  row: { state: string; expires_at: number },
  now: number,
): InvitationState {
  const stored = INVITATION_STATES.find((state) => state === row.state);
  if (stored === undefined) {
    // An unknown stored value is not shown as something it may not be: it reads as the end state.
    return "expired";
  }
  if ((stored === "pending" || stored === "claimed") && row.expires_at <= now) {
    return "expired";
  }
  return stored;
}

// What the sender is shown. Read-time expiry first; then inert and silenced rows are pending, and a
// report is a refusal (the two render byte for byte alike).
export function senderFacingState(
  row: {
    state: string;
    expires_at: number;
    inert?: number | boolean | null;
    silenced?: boolean;
  },
  now: number,
): InvitationState {
  const effective = effectiveInvitationState(row, now);
  if (effective === "pending" || effective === "claimed") {
    if (effective === "claimed" && row.silenced === true) {
      return "pending";
    }
    return effective;
  }
  if (effective === "reported") {
    return "declined";
  }
  return effective;
}

export interface SenderWord {
  word: string;
  variant: TagVariant;
  icon: IconName;
}

// The D74 words of the sender's views: « Refusée » for a refusal and a report alike.
export const SENDER_WORDS: Record<InvitationState, SenderWord> = {
  pending: { word: "En attente", variant: "neutral", icon: "clock" },
  claimed: { word: "À confirmer", variant: "attention", icon: "user" },
  confirmed: { word: "Acceptée", variant: "ok", icon: "check" },
  declined: { word: "Refusée", variant: "neutral", icon: "x" },
  reported: { word: "Refusée", variant: "neutral", icon: "x" },
  sender_declined: { word: "Non confirmée", variant: "neutral", icon: "x" },
  revoked: { word: "Retirée", variant: "neutral", icon: "x" },
  expired: { word: "Expirée", variant: "neutral", icon: "clock" },
};
