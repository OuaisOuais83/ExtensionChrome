// The thread of a message as a list (plan 08-04, UI-SPEC D122): one line per message the person sent
// or received in the chain, oldest first. Metadata only: the direction, the verified address of the
// other person, the date, the state word and a link to the person's own page for that message.
// Nothing a person wrote can reach it, and the message the page is about is marked and not linked.
// The thread is a plain list, never a card and never an Untrusted look-alike (D100).
import { MetaTail } from "./components.tsx";
import { fmtDay, fmtTime, fr } from "./page.tsx";

// What the list needs of one message; core/thread.ts ThreadItem has exactly these fields.
export interface ThreadListItem {
  id: string;
  mine: boolean;
  otherEmail: string;
  createdAt: number;
  state: "delivered" | "accepted" | "read" | "refused" | "recalled" | "expired";
  isCurrent: boolean;
}

// The state words of the phase-5 vocabulary: the sender's words for a message the person sent, the
// recipient's words for one they received (a message that waits for their decision is « À décider »).
const SENT_WORDS: Record<ThreadListItem["state"], string> = {
  delivered: "Livré",
  accepted: "Accepté",
  read: "Transmis à Claude",
  refused: "Refusé",
  recalled: "Rappelé",
  expired: "Expiré",
};

const RECEIVED_WORDS: Record<ThreadListItem["state"], string> = {
  ...SENT_WORDS,
  delivered: "À décider",
};

const COPY = {
  sent: "Envoyé par vous le",
  received: "Reçu de",
  current: "(ce message)",
  view: "Voir",
  viewHint: "le message du",
} as const;

function ThreadLine(props: { item: ThreadListItem }) {
  const { item } = props;
  const words = item.mine ? SENT_WORDS : RECEIVED_WORDS;
  const day = fmtDay(item.createdAt);
  // A message the person sent is read on /envois, one they received on /messages.
  const href = item.mine ? `/envois/${item.id}` : `/messages/${item.id}`;
  return (
    <li class={item.isCurrent ? "thread-item thread-current" : "thread-item"}>
      {item.mine ? COPY.sent : `${COPY.received} ${item.otherEmail} le`}{" "}
      <time datetime={new Date(item.createdAt).toISOString()}>
        {`${day} à ${fmtTime(item.createdAt)}`}
      </time>
      <MetaTail>{words[item.state]}</MetaTail>
      {item.isCurrent ? (
        <MetaTail>{COPY.current}</MetaTail>
      ) : (
        <MetaTail>
          <a href={href}>
            {COPY.view}
            <span class="sr-only">{` ${COPY.viewHint} ${day}`}</span>
          </a>
        </MetaTail>
      )}
    </li>
  );
}

// The thread of a page, or nothing: it is shown only when the chain has at least two messages. The
// page gives the heading that says what it is about: a reply sees « Fil de cette réponse », a
// message that has replies sees « Réponses à ce message ».
export function ThreadList(props: {
  heading: string;
  items: readonly ThreadListItem[];
}) {
  if (props.items.length < 2) {
    return null;
  }
  return (
    <section class="flow-section">
      <h2>{fr(props.heading)}</h2>
      <ol class="thread">
        {props.items.map((item) => (
          <ThreadLine item={item} />
        ))}
      </ol>
    </section>
  );
}
