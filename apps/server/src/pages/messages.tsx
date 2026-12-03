// The inbox and the send counter (UI-SPEC P14; plan 03-08). A row carries the verified e-mail of
// the sender, a state tag, the date and the size, and nothing else: never a title, an excerpt or
// the display name the sender chose (D13). The counter is the only phase-3 surface for senders.

import type { Context } from "hono";
import type { AuthorizeBindings } from "../authorize.tsx";
import { openInClaudePhrase } from "../core/claude-link.ts";
import { countSends } from "../core/credits.ts";
import {
  countActiveContacts,
  type InboxRow,
  type InboxTag,
  listInbox,
} from "../core/messages.ts";
import {
  Button,
  DefinitionList,
  type IconName,
  ListRow,
  MetaTail,
  Tag,
  type TagVariant,
} from "../ui/components.tsx";
import { FigEmpty } from "../ui/figures.tsx";
import { OpenInClaude } from "../ui/open-in-claude.tsx";
import { fmtInt, fr, Page, plural, renderPage } from "../ui/page.tsx";
import { Moment, requireUser } from "./contacts.tsx";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

const COPY = {
  title: "Messages",
  lead: "Les messages envoyés par vos contacts arrivent ici. Vous décidez de chacun avant de pouvoir le lire.",
  // Added to the lead once a message is accepted (UI-SPEC « Deltas to phase-3 pages »).
  leadClaude: (product: string) =>
    `Pour les lire dans Claude, dites-lui : « ${openInClaudePhrase(product)} »`,
  counterLabel: "Envois effectués",
  counterHelper:
    "Nombre de briefs envoyés depuis votre Claude. Un brief renvoyé à l'identique n'est compté qu'une fois.",
  pendingHeading: (count: string) => `À décider (${count})`,
  doneHeading: (count: string) => `Déjà traités (${count})`,
  receivedOn: "Reçu le",
  // A reply (plan 08-04, UI-SPEC D120, D121): a plain tag after the status tag and one line.
  replyTag: "Réponse",
  replyTo: "En réponse à votre envoi du",
  replyGone: "En réponse à un message qui n'est plus disponible",
  // A skill (plan 09-07, UI-SPEC D134, D148): a plain tag after the status tag, an action worded for a
  // skill, and the entry to the skills the person installed, always shown.
  skillTag: "Skill",
  // A brief read once (plan 10-05, D152): a plain tag after the state tag. Once read, the state word
  // says the text is gone (the web can have read it as well as Claude, so never « transmis »).
  readOnceTag: "Lecture unique",
  readOnceRead: "Lu, texte effacé",
  readOnceReadAction: "Voir le message",
  // A version of a brief (plan 10-07, D152): a plain tag after the state tag; it wins over the other
  // kinds (a version is never read once).
  versionTag: (no: number) => `Version ${no}`,
  skillsLink: "Vos skills reçues",
  skillAction: { decide: "Examiner la skill", other: "Voir la skill" },
  limit: "Les 50 messages les plus récents sont affichés.",
  timezone: "Heures de Paris.",
  emptyHeading: "Aucun message pour le moment.",
  emptyBody: "Quand un contact vous envoie un message, il apparaît ici.",
  emptyStart:
    "Pour commencer, invitez une personne de confiance depuis la page Contacts.",
  emptyAction: "Inviter un contact",
} as const;

const TAGS: Record<
  InboxTag,
  {
    variant: TagVariant;
    icon: IconName;
    label: string;
    action: string;
    // The second meta line of a closed message: « Rappelé le {date} », « Expiré le {date} ».
    closedOn?: string;
  }
> = {
  decide: {
    variant: "attention",
    icon: "mail",
    label: "À décider",
    action: "Examiner le message",
  },
  accepted: {
    variant: "ok",
    icon: "check",
    label: "Accepté",
    action: "Lire le message",
  },
  // The server only knows that the text was handed to a connected Claude: never « lu » (D32).
  read: {
    variant: "ok",
    icon: "check",
    label: "Transmis à Claude",
    action: "Lire le message",
  },
  refused: {
    variant: "neutral",
    icon: "x",
    label: "Refusé",
    action: "Voir le message",
  },
  // Closed by its sender (UI-SPEC D49): neutral, never a warning.
  recalled: {
    variant: "neutral",
    icon: "undo-2",
    label: "Rappelé",
    action: "Voir le message",
    closedOn: "Rappelé le",
  },
  // Its validity ended, or a contact ended before it was decided.
  expired: {
    variant: "neutral",
    icon: "clock",
    label: "Expiré",
    action: "Voir le message",
    closedOn: "Expiré le",
  },
  // An earlier version of a brief (plan 10-07, D152): a newer one is open, or its text was erased when
  // the person accepted a newer one. Neutral: nothing is asked of the person.
  superseded: {
    variant: "neutral",
    icon: "undo-2",
    label: "Remplacée",
    action: "Voir le message",
  },
  // An open message that lost its bytes with no closed state: should not happen.
  unavailable: {
    variant: "neutral",
    icon: "clock",
    label: "Indisponible",
    action: "Voir le message",
  },
};

function characters(count: number): string {
  return `${fmtInt(count)} ${plural(count, "caractère", "caractères")}`;
}

function MessageRow(props: { row: InboxRow }) {
  const { row } = props;
  const isSkill = row.isSkill === true;
  const isReadOnce = row.readOnce === true;
  const base = TAGS[row.tag];
  const tag =
    isReadOnce && row.tag === "read"
      ? {
          ...base,
          label: COPY.readOnceRead,
          action: COPY.readOnceReadAction,
        }
      : base;
  // The kind comes after the state: a reply, a skill or a read-once brief (a message is never two).
  const kind =
    row.replyToId !== null
      ? COPY.replyTag
      : row.versionNo !== undefined
        ? COPY.versionTag(row.versionNo)
        : isSkill
          ? COPY.skillTag
          : isReadOnce
            ? COPY.readOnceTag
            : null;
  const action = isSkill
    ? row.tag === "decide"
      ? COPY.skillAction.decide
      : COPY.skillAction.other
    : tag.action;
  return (
    <ListRow
      headingLevel={3}
      title={row.senderEmail}
      tag={
        kind === null ? (
          <Tag variant={tag.variant} icon={tag.icon}>
            {tag.label}
          </Tag>
        ) : (
          <div>
            <Tag variant={tag.variant} icon={tag.icon}>
              {tag.label}
            </Tag>{" "}
            <Tag>{kind}</Tag>
          </div>
        )
      }
      meta={
        <>
          <p>
            {COPY.receivedOn} <Moment at={row.createdAt} withTime />
            <MetaTail>{characters(row.sizeChars)}</MetaTail>
          </p>
          {row.replyToId === null ? null : row.parentCreatedAt === null ? (
            <p>{fr(COPY.replyGone)}</p>
          ) : (
            <p>
              {COPY.replyTo} <Moment at={row.parentCreatedAt} />
            </p>
          )}
          {tag.closedOn === undefined || row.closedAt === null ? null : (
            <p>
              {tag.closedOn} <Moment at={row.closedAt} />
            </p>
          )}
        </>
      }
      action={
        <Button variant="secondary" href={`/messages/${row.id}`}>
          {action}
          <span class="sr-only"> de {row.senderEmail}</span>
        </Button>
      }
    />
  );
}

function Section(props: {
  heading: string;
  rows: readonly InboxRow[];
  total: number;
}) {
  return (
    <section class="flow-section">
      <h2>{props.heading}</h2>
      <ul class="rows">
        {props.rows.map((row) => (
          <MessageRow row={row} />
        ))}
      </ul>
      {props.total > props.rows.length ? (
        <p class="caption">{fr(COPY.limit)}</p>
      ) : null}
    </section>
  );
}

export async function messagesGet(c: Ctx): Promise<Response> {
  const user = await requireUser(c, "/messages");
  if (user instanceof Response) {
    return user;
  }
  const [inbox, sends] = await Promise.all([
    listInbox(c.env.DB, user.id, Date.now()),
    countSends(c.env.DB, user.id),
  ]);
  const empty = inbox.pendingCount === 0 && inbox.doneCount === 0;
  const canReadInClaude = [...inbox.pending, ...inbox.done].some(
    (row) => row.tag === "accepted" || row.tag === "read",
  );
  const hasContact = empty
    ? (await countActiveContacts(c.env.DB, user.id)) > 0
    : true;
  return renderPage(
    <Page
      title={COPY.title}
      productName={c.env.PRODUCT_NAME}
      shell="app"
      nav={{ signedIn: true }}
      activeNav="messages"
    >
      <div class="flow-page">
        <h1>{COPY.title}</h1>
        <p>
          {fr(
            canReadInClaude
              ? `${COPY.lead} ${COPY.leadClaude(c.env.PRODUCT_NAME)}`
              : COPY.lead,
          )}
        </p>
        {inbox.pendingCount === 0 ? null : (
          <OpenInClaude productName={c.env.PRODUCT_NAME} />
        )}
        <div class="actions">
          <Button variant="link" href="/skills">
            {COPY.skillsLink}
          </Button>
        </div>
        <section class="flow-section">
          <DefinitionList
            variant="figure"
            items={[{ term: COPY.counterLabel, detail: fmtInt(sends) }]}
          />
          <p class="caption">{fr(COPY.counterHelper)}</p>
        </section>
        {empty ? (
          <section class="empty">
            <FigEmpty />
            <h2>{fr(COPY.emptyHeading)}</h2>
            <p>{fr(COPY.emptyBody)}</p>
            {hasContact ? null : <p>{fr(COPY.emptyStart)}</p>}
            <Button variant="primary" href="/contacts">
              {COPY.emptyAction}
            </Button>
          </section>
        ) : (
          <>
            {inbox.pendingCount === 0 ? null : (
              <Section
                heading={COPY.pendingHeading(fmtInt(inbox.pendingCount))}
                rows={inbox.pending}
                total={inbox.pendingCount}
              />
            )}
            {inbox.doneCount === 0 ? null : (
              <Section
                heading={COPY.doneHeading(fmtInt(inbox.doneCount))}
                rows={inbox.done}
                total={inbox.doneCount}
              />
            )}
            <p class="caption">{COPY.timezone}</p>
          </>
        )}
      </div>
    </Page>,
  );
}
