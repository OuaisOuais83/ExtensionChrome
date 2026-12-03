// The single home of the read-time rule of a sent message (UI-SPEC « Read-time expiry rule », plan
// 05-01, decision P2). Every surface that tells a sender what became of a message reads its state
// through effectiveState(): a message whose validity is over is « expired » whatever the stored
// state says and whether or not the hourly run has passed. The hourly run only aligns the stored
// state and destroys bytes; it never changes what a page shows.
//
// A refused or recalled message keeps its own word: it was closed before its validity ended, and
// « Expiré » would be false for it (a recall in particular is a decision of the sender).

export type SentState =
  | "delivered"
  | "accepted"
  | "read"
  | "refused"
  | "recalled"
  | "expired";

// msg_ + 22 base64url characters: the format of every message id, checked before any query.
export const MESSAGE_ID_PATTERN = /^msg_[A-Za-z0-9_-]{22}$/;

const SENT_STATES: ReadonlySet<string> = new Set<SentState>([
  "delivered",
  "accepted",
  "read",
  "refused",
  "recalled",
  "expired",
]);

// The states a message is still open in: it can be decided, read or transmitted until its validity
// ends.
const OPEN_STATES: ReadonlySet<string> = new Set<SentState>([
  "delivered",
  "accepted",
  "read",
]);

export function effectiveState(
  row: { state: string; expires_at: number },
  now: number,
): SentState {
  if (!SENT_STATES.has(row.state)) {
    // The CHECK of the table makes this unreachable; an unknown word is never shown as open.
    return "expired";
  }
  if (OPEN_STATES.has(row.state) && row.expires_at <= now) {
    return "expired";
  }
  return row.state as SentState;
}

// UI-SPEC D39: recallable while the message is delivered or accepted, no Claude has received its
// text (read_at null) and its validity is not over.
//
// A version of a brief (version_no not null, plan 10-07) only while it is delivered: its acceptance
// erased the text of the earlier versions, so recalling it afterwards would leave its recipient with
// nothing, including an earlier version their Claude had read (quick fix 2026-12-03, finding 1).
// The twin of the WHERE of recallMessage.
export function isRecallable(
  row: {
    state: string;
    read_at: number | null;
    expires_at: number;
    version_no: number | null;
  },
  now: number,
): boolean {
  const state = effectiveState(row, now);
  if (row.version_no !== null) {
    return state === "delivered" && row.read_at === null;
  }
  return (
    (state === "delivered" || state === "accepted") && row.read_at === null
  );
}
