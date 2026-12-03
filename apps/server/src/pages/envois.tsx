// The sender's pages (UI-SPEC P22 to P24b, D37 to D39, D43, D50; plans 05-01 and 05-02). Sender
// only: the recipient, a stranger, an unknown and a malformed id are the same 404 page, so no page
// is an oracle. A row carries the recipient's verified e-mail and the state of the message, never a
// title, an excerpt or any text of the brief (D13). The page of one message shows the text that was
// sent, written by the sender's own Claude, only inside the untrusted box and only after its
// SHA-256, recomputed here, equals the one of the receipt. GET never writes: link scanners and
// previews fetch it. The recall is a same-origin POST, then a redirect back to the message (the
// page shows what the server committed).
//
// Vocabulary (D50): « rappeler » for a message, never « supprimer ».
import type { Context } from "hono";
import { isSameOriginPost } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import {
  progressForSender,
  type SenderProgress,
} from "../core/action-progress.ts";
import { SENDER_WORDS } from "../core/invite/state.ts";
import { MESSAGE_ID_PATTERN, type SentState } from "../core/message-state.ts";
import { type OpenedMessage, readAccepted } from "../core/messages.ts";
import { dispatchNotification } from "../core/notify.ts";
import { fmtDuration } from "../core/policy/egress.ts";
import { MESSAGE_TTL_MS } from "../core/send-message.ts";
import {
  getSentInvitation,
  getSentView,
  listSent,
  recallMessage,
  type SentEntry,
  type SentInvitationRow,
  type SentRow,
} from "../core/sent.ts";
import { withdrawSkill } from "../core/skill-withdraw.ts";
import { type ThreadItem, threadFor } from "../core/thread.ts";
import { versionEligibility } from "../core/version.ts";
import { logEvent } from "../log.ts";
import { contentParts, REPLY_PART_LABEL } from "../read/content-parts.ts";
import {
  Alert,
  Button,
  Card,
  CommandBlock,
  countInvisible,
  DefinitionList,
  Details,
  type IconName,
  JumpLinks,
  ListRow,
  MetaTail,
  markInvisible,
  SkillManifest,
  SkillSource,
  Tag,
  type TagVariant,
  UntrustedBlock,
  UntrustedInline,
} from "../ui/components.tsx";
import { FigEmpty } from "../ui/figures.tsx";
import { currentPendingCount } from "../ui/nav-context.ts";
import {
  fmtDay,
  fmtInt,
  fmtTime,
  fr,
  type NavState,
  Page,
  plural,
  renderPage,
  renderStatus,
} from "../ui/page.tsx";
import { ThreadList } from "../ui/thread-list.tsx";
import { keyringFromEnv } from "../vault/vault.ts";
import { Moment, redirect, requireUser } from "./contacts.tsx";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

const SIGNED_IN: NavState = { signedIn: true };

const COPY = {
  title: "Messages envoyés",
  // The entry to the web deposit of a skill (plan 09-05, UI-SPEC D148): always shown.
  sendSkill: "Envoyer une skill",
  // The entries to the web composer (plan 10-11, UI-SPEC D164): a brief written on the site, and a new
  // version of a brief that was sent.
  writeBrief: "Écrire un brief",
  newVersion: "Envoyer une nouvelle version",
  // The validity comes from the constant through fmtDuration, never from a literal.
  lead: (ttl: string) =>
    `Les briefs envoyés depuis votre Claude, avec leur état. Vous pouvez rappeler un message tant que votre contact ne l'a pas transmis à son Claude. Chaque message reste lisible ${ttl}, puis il est effacé.`,
  heldBefore: "Les envois qui attendent votre confirmation sont dans « ",
  heldLink: "Envois en attente",
  heldAfter: " ».",
  legendSummary: "Que signifient ces états ?",
  legend: (product: string, ttl: string) => [
    `Livré : le message est arrivé dans la boîte de réception de votre contact sur ${product}. Il ne l'a pas encore accepté ni refusé.`,
    "Accepté : votre contact l'a accepté ; le texte s'affiche sur sa page web.",
    `Transmis à Claude : le texte a été remis au Claude de votre contact. C'est ce que ${product} peut savoir de la lecture : pas si le texte a été lu en entier.`,
    "Refusé : votre contact l'a refusé sans voir le texte, qui est ensuite effacé.",
    "Rappelé : vous l'avez rappelé ; personne ne peut plus l'ouvrir et le texte est effacé.",
    `Expiré : sa durée de ${ttl} est passée, ou le contact a pris fin avant que le destinataire l'accepte ; personne ne peut plus l'ouvrir et le texte est effacé.`,
  ],
  sentOn: "Envoyé le",
  // A reply (plan 08-04, UI-SPEC D120, D121): a plain tag after the state tag and one line.
  replyTag: "Réponse",
  // A brief read once (plan 10-05, UI-SPEC D152, D165): a plain tag, and the sentences of its page.
  readOnceTag: "Lecture unique",
  readOnceReadTag: "Lu",
  readOnceNotice:
    "Brief à lecture unique : son texte n'est pas affiché, ni avant ni après sa lecture.",
  readOnceReadOn: "Lu le",
  readOnceErased: "texte effacé",
  // A version of a brief (plan 10-07, UI-SPEC D152, D165): a plain tag after the state tag, the facts
  // of its page and the sentence of an earlier version whose text an accepted newer one erased.
  versionTag: (no: number) => `Version ${no}`,
  // A message sent through a send list (plan 10-09, UI-SPEC D152, D165): a plain tag and a fact, never
  // the name of the list.
  listTag: "Liste",
  listTerm: "Envoyé via une liste",
  listFact: "Oui",
  // The progress on the actions of a brief (plan 10-10, UI-SPEC D165, G21): one sentence until the
  // recipient chooses to share it, then the count, the date and each action.
  actionsHeading: "Actions à suivre",
  actionsNotShared: (email: string) =>
    `${email} n'a pas choisi de partager l'avancement.`,
  // A recalled, expired or replaced brief (quick fix 2026-12-03, finding 2): its closure cleared the
  // consent, so nothing of the progress is shown any more, whatever the recipient had chosen.
  actionsClosed: "Ce brief est fermé : son avancement n'est plus affiché.",
  actionsCount: (done: number, total: number) => `${done} sur ${total} faites`,
  actionsUpdated: (day: string, time: string) =>
    ` (mise à jour le ${day} à ${time})`,
  actionDone: "faite",
  actionTodo: "à faire",
  replacedTag: "Remplacée",
  versionTerm: "Version",
  versionPrevious: "Version précédente",
  versionErased: (day: string, no: number | null) =>
    no === null
      ? `Texte effacé le ${day} : votre contact a accepté une version plus récente.`
      : `Texte effacé le ${day} : votre contact a accepté la version ${no}.`,
  threadOfVersion: "Fil de ce brief",
  replyTo: "En réponse au message reçu le",
  replyGone: "En réponse à un message qui n'est plus disponible",
  // The thread section (UI-SPEC D122): a reply sees the thread, a message sees its replies.
  threadOfReply: "Fil de cette réponse",
  threadOfMessage: "Réponses à ce message",
  action: "Voir l'envoi",
  limit: "Les 50 messages les plus récents sont affichés.",
  timezone: "Heures de Paris.",
  emptyHeading: "Aucun message envoyé pour le moment.",
  emptyBody:
    "Pour envoyer un brief, dites à votre Claude : « Envoie ce brief à [nom du contact] ». Chaque message envoyé apparaît ici avec son état.",
  emptyStart: "Commencez par inviter une personne de confiance.",
  emptyAction: "Inviter un contact",
  detail: {
    // One title for every variant: nothing about the message reaches <title>.
    title: "Message envoyé",
    sentTo: "Message envoyé à",
    verifiedBy: (product: string) => `Adresse vérifiée par ${product}`,
    nameLabel: "Nom choisi par ce contact, non vérifié",
    size: "Taille",
    state: "État",
    text: "Texte",
    erased: "Effacé",
    back: "Retour aux envois",
    readableUntil: "Lisible jusqu'au",
    acceptedOn: "Accepté le",
    handedOn: "Transmis à Claude le",
    refusedOn: "Refusé le",
    recalledOn: "Rappelé le",
    expiredOn: "Expiré le",
    recallHeading: "Rappeler ce message",
    recallDelivered:
      "Votre contact ne l'a pas encore accepté : il n'a pas vu le texte. Si vous le rappelez, il ne pourra jamais l'ouvrir.",
    recallAccepted: (day: string) =>
      `Votre contact l'a accepté le ${day} : le texte s'est affiché sur sa page web, et il a pu le lire, le copier ou le télécharger. Le rappel l'empêche de l'ouvrir à nouveau, sur le web comme dans son Claude, mais ne retire pas ce qu'il a déjà vu ou copié.`,
    recallAction: "Rappeler ce message",
    impossibleHeading: "Rappel impossible",
    impossible: (when: string, until: string) =>
      `Ce message a été transmis au Claude de votre contact le ${when}. Il ne peut plus être rappelé : ce que son Claude a reçu ne peut pas lui être retiré. Votre contact peut encore le lire sur le web jusqu'au ${until}.`,
    jumpRecall: "Rappeler ce message",
    jumpText: "Texte envoyé",
    jumpHash: "Empreinte",
    textHeading: "Texte envoyé",
    textLine:
      "Voici le texte exact que votre contact reçoit. Les liens ne sont pas cliquables et les images ne sont pas chargées.",
    // Phase-4 wording of the invisible-character warning, in the present tense of a text that has
    // already left (the held-send page says « sera »).
    invisibleLead: (count: number) =>
      `Ce texte contient ${fmtInt(count)} ${plural(count, "caractère invisible", "caractères invisibles")}.`,
    invisibleBody:
      "Certains peuvent changer le sens de lecture du texte. Ils sont signalés par des repères comme [U+202E] dans le texte ci-dessous. Le texte envoyé est identique à l'original, sans ces repères.",
    partLabels: {
      title: "Titre",
      objective: "Objectif",
      context: "Contexte",
      decisions: "Décisions",
      constraints: "Contraintes",
      openQuestions: "Questions ouvertes",
    },
    unavailableRefused:
      "Votre contact a refusé ce message sans voir le texte. Le texte n'est plus disponible ici.",
    unavailableRecalled: (product: string) =>
      `Vous avez rappelé ce message. Le texte a été effacé de ${product}.`,
    unavailableExpired: (product: string) =>
      `Ce message n'est plus disponible : sa durée de validité est passée, ou le contact a pris fin avant que le destinataire l'accepte. Le texte est effacé de ${product}.`,
    hashHeading: "Empreinte",
    hashLabel: "Empreinte SHA-256 du reçu",
    hashHint:
      "Touchez l'empreinte ou cliquez dessus pour la sélectionner, puis copiez-la.",
    hashSentence:
      "C'est l'empreinte de votre reçu d'envoi. Votre contact voit la même : si une seule lettre avait changé, elle serait différente.",
    corrupted: {
      heading: "Ce texte ne peut pas être affiché",
      body: "Il ne correspond pas à l'empreinte enregistrée, donc rien n'est affiché. Le rappel reste possible si l'état le permet.",
    },
  },
  // A skill sent (plan 09-07, UI-SPEC D134, D145): the plain tag, the status words of a skill and the
  // wording of a text that is a file. There is no recall: the withdrawal is its own page (plan 09-09).
  skill: {
    tag: "Skill",
    title: "Skill envoyée",
    sentTo: "Skill envoyée à",
    installedOn: "Installée le",
    refusedOn: "Refusée le",
    retiredOn: "Retirée le",
    expiredOn: "Expirée le",
    textHeading: "Texte envoyé",
    textLine:
      "Voici le texte exact que votre contact examine, avec son empreinte. Les liens ne sont pas cliquables et les images ne sont pas chargées.",
    sourceLabel: "Texte brut de SKILL.md, contenu non vérifié",
    unavailableRefused:
      "Votre contact a refusé cette skill sans l'installer. Le texte n'est plus disponible ici.",
    unavailableRetired: (product: string) =>
      `Vous avez retiré cette skill. Le texte a été effacé de ${product}.`,
    // A retired skill that its contact had installed: the copy they keep to identify it is the one
    // thing HopBrief still holds (decision S9, UI-SPEC D145).
    unavailableRetiredKept: (product: string) =>
      `Vous avez retiré cette skill. Le texte a été effacé de ${product}, sauf la copie que votre contact garde pour l'identifier jusqu'à ce qu'elle soit marquée retirée.`,
    unavailableExpired: (product: string) =>
      `Cette skill n'est plus disponible : sa durée de validité est passée, ou le contact a pris fin avant que le destinataire la décide. Le texte est effacé de ${product}.`,
    // The text of an installed skill that was erased (plan 09-08, B3): the person marked it removed from
    // their Claude, or installed a newer version. The state stays « Installée », the text is gone.
    unavailableErased: (product: string) =>
      `Votre contact n'a plus cette skill installée : il l'a marquée retirée de son Claude, ou il a installé une version plus récente. ${product} n'en garde plus le texte.`,
    corruptedBody:
      "Il ne correspond pas à l'empreinte enregistrée, donc rien n'est affiché.",
    // The withdrawal (plan 09-09, UI-SPEC D145, P83): the action, the confirmation page and its words.
    withdraw: {
      heading: "Retirer cette skill",
      installed: (day: string) =>
        `Votre contact l'a installée le ${day}. Si vous la retirez, un e-mail le prévient ; elle reste dans son Claude tant qu'il ne la désactive pas.`,
      undecided:
        "Votre contact ne l'a pas encore examinée. Si vous la retirez, il ne pourra jamais l'ouvrir.",
      action: "Retirer cette skill",
      title: "Retirer une skill",
      confirmHeading: "Retirer cette skill ?",
      sentTo: "Cette skill a été envoyée à",
      installedBody: (email: string, product: string) =>
        `Un e-mail prévient votre contact ${email}. Si votre contact l'a déjà importée dans son Claude, ${product} ne peut pas l'en retirer : la désactiver reste à sa main. ${product} efface tout de suite la skill de ses serveurs, sauf la copie que votre contact garde pour l'identifier jusqu'à ce qu'elle soit marquée retirée.`,
      undecidedBody: (product: string) =>
        `Votre contact ne l'a pas encore examinée : il ne pourra jamais l'ouvrir. ${product} efface tout de suite la skill de ses serveurs. Votre contact n'est pas prévenu par e-mail.`,
      keep: "Garder la skill",
      confirm: "Retirer la skill",
    },
  },
  // An invitation whose brief is held for a person who is not yet a contact (plan 06-11, UI-SPEC
  // « /envois » deltas). The words of the state are the D74 ones, shared with the share page.
  invitation: {
    fallbackTitle: "Adresse invitée",
    sentTo: "Message envoyé à",
    notContact:
      "Adresse invitée, pas encore un contact. Seuls la première lettre et le domaine sont conservés.",
    heading: "Invitation",
    retained:
      "Ce brief est retenu dans une invitation : il n'est remis qu'après votre confirmation du contact.",
    view: "Voir l'invitation",
    viewHint: (hint: string) => ` envoyée à ${hint}`,
    validUntil: "Lien valable jusqu'au",
    acceptedOn: "Acceptée le",
    confirmBefore: "À confirmer avant le",
    declinedOn: "Refusée le",
    notConfirmedOn: "Non confirmée le",
    revokedOn: "Retirée le",
    expiredOn: "Expirée le",
  },
  flash: {
    rappele: {
      kind: "success",
      text: (product: string) =>
        `Message rappelé. Votre contact ne peut plus l'ouvrir, ni sur le web ni dans son Claude, et le texte a été effacé de ${product}.`,
    },
    "rappel-impossible": {
      kind: "info",
      text: () =>
        "Le message n'a pas pu être rappelé : son état a changé entre-temps. Voici son état actuel.",
    },
    // The withdrawal of a skill (plan 09-09, UI-SPEC D145): the one that notified an installed copy's
    // owner, the one of a skill nobody had decided yet, and the one that found it already closed.
    retiree: {
      kind: "success",
      text: () => "Skill retirée. Un e-mail a prévenu votre contact.",
    },
    "retiree-non-installee": {
      kind: "success",
      text: () => "Skill retirée. Votre contact ne peut plus l'ouvrir.",
    },
    "retrait-impossible": {
      kind: "info",
      text: () =>
        "La skill n'a pas pu être retirée : son état a changé entre-temps. Voici son état actuel.",
    },
  },
  notFound: {
    heading: "Ce message est introuvable",
    body: (email: string) =>
      `Il n'existe pas, ou il n'a pas été envoyé depuis le compte ${email}. Si vous avez plusieurs comptes, connectez-vous avec celui de votre Claude.`,
    bodySignedOut:
      "Connectez-vous avec le compte de votre Claude pour consulter vos messages envoyés.",
    signIn: "Se connecter",
    switchAccount: "Changer de compte",
  },
  confirm: {
    title: "Rappeler un message",
    heading: "Rappeler ce message ?",
    sentTo: "Ce message a été envoyé à",
    consequences: "Ce qui se passe si vous rappelez",
    firstDelivered:
      "Votre contact ne pourra jamais l'ouvrir, ni sur le web ni dans son Claude. Il n'a pas vu le texte.",
    firstAccepted: (day: string) =>
      `Votre contact ne pourra plus l'ouvrir, ni sur le web ni dans son Claude. Il a pu voir le texte sur sa page web depuis le ${day} : ce qu'il a déjà lu, copié ou téléchargé reste chez lui.`,
    common: (product: string) => [
      `Le texte est effacé de ${product} tout de suite : vous ne pourrez plus le revoir ici. L'empreinte reste dans votre historique.`,
      "Votre contact voit « Rappelé » à la place du message. Nous ne lui envoyons pas d'e-mail.",
      "Si son Claude l'ouvre avant que vous confirmiez, le rappel ne sera plus possible.",
      "Le rappel est définitif. Pour envoyer à nouveau ce brief, demandez à votre Claude de le renvoyer : il partira comme un nouveau message.",
    ],
    verify: "Vérifiez le destinataire ci-dessus avant de rappeler.",
    keep: "Garder le message",
    recall: "Rappeler le message",
  },
} as const;

// D38: one word per state, icon + word + colour.
const TAGS: Record<
  SentState,
  { variant: TagVariant; icon: IconName; label: string }
> = {
  delivered: { variant: "neutral", icon: "mail", label: "Livré" },
  accepted: { variant: "ok", icon: "check", label: "Accepté" },
  read: { variant: "ok", icon: "check", label: "Transmis à Claude" },
  refused: { variant: "neutral", icon: "x", label: "Refusé" },
  recalled: { variant: "neutral", icon: "undo-2", label: "Rappelé" },
  expired: { variant: "neutral", icon: "clock", label: "Expiré" },
};

// The status words of a skill (D145): the decision of a skill is its install on the web.
const SKILL_TAGS: Record<
  SentState,
  { variant: TagVariant; icon: IconName; label: string }
> = {
  delivered: {
    variant: "neutral",
    icon: "mail",
    label: "En attente de décision",
  },
  accepted: { variant: "ok", icon: "check", label: "Installée" },
  read: { variant: "ok", icon: "check", label: "Installée" },
  refused: { variant: "neutral", icon: "x", label: "Refusée" },
  recalled: { variant: "neutral", icon: "undo-2", label: "Retirée" },
  expired: { variant: "neutral", icon: "clock", label: "Expirée" },
};

function StateTag(props: {
  state: SentState;
  skill?: boolean;
  readOnce?: boolean;
}) {
  const tag = (props.skill === true ? SKILL_TAGS : TAGS)[props.state];
  // A read-once brief that was read says « Lu »: the read may have been on the web, not in Claude.
  const label =
    props.readOnce === true && props.state === "read"
      ? COPY.readOnceReadTag
      : tag.label;
  return (
    <Tag variant={tag.variant} icon={tag.icon}>
      {label}
    </Tag>
  );
}

function characters(count: number): string {
  return `${fmtInt(count)} ${plural(count, "caractère", "caractères")}`;
}

function when(ms: number): string {
  return `${fmtDay(ms)} à ${fmtTime(ms)}`;
}

function isFlashKey(
  value: string | undefined,
): value is keyof typeof COPY.flash {
  return value !== undefined && Object.hasOwn(COPY.flash, value);
}

// The dated fact of a state, by the word of the state.
function dated(row: SentRow): { term: string; at: number; withTime: boolean } {
  if (row.isSkill) {
    return datedSkill(row);
  }
  switch (row.state) {
    case "delivered":
      return {
        term: COPY.detail.readableUntil,
        at: row.expiresAt,
        withTime: false,
      };
    case "accepted":
      return {
        term: COPY.detail.acceptedOn,
        at: row.acceptedAt ?? row.createdAt,
        withTime: true,
      };
    case "read":
      return {
        term: row.readOnce ? COPY.readOnceReadOn : COPY.detail.handedOn,
        at: row.readAt ?? row.createdAt,
        withTime: true,
      };
    case "refused":
      return {
        term: COPY.detail.refusedOn,
        at: row.refusedAt ?? row.createdAt,
        withTime: true,
      };
    case "recalled":
      return {
        term: COPY.detail.recalledOn,
        at: row.recalledAt ?? row.createdAt,
        withTime: true,
      };
    case "expired":
      return {
        term: COPY.detail.expiredOn,
        at: row.expiresAt,
        withTime: false,
      };
  }
}

// The dated fact of a skill, by the status word of a skill: the install is the decision, and the
// moment its Claude read it is not a fact the sender is shown.
function datedSkill(row: SentRow): {
  term: string;
  at: number;
  withTime: boolean;
} {
  switch (row.state) {
    case "accepted":
    case "read":
      return {
        term: COPY.skill.installedOn,
        at: row.acceptedAt ?? row.createdAt,
        withTime: true,
      };
    case "refused":
      return {
        term: COPY.skill.refusedOn,
        at: row.refusedAt ?? row.createdAt,
        withTime: true,
      };
    case "recalled":
      return {
        term: COPY.skill.retiredOn,
        at: row.recalledAt ?? row.createdAt,
        withTime: true,
      };
    case "expired":
      return { term: COPY.skill.expiredOn, at: row.expiresAt, withTime: false };
    default:
      return {
        term: COPY.detail.readableUntil,
        at: row.expiresAt,
        withTime: false,
      };
  }
}

// The dated facts of an invitation, by the sender-facing word of its state. An expired invitation
// prints the date its validity ended, the same before and after the hourly run (D77).
function invitationFacts(
  row: SentInvitationRow,
): Array<{ term: string; at: number; withTime: boolean }> {
  const copy = COPY.invitation;
  const decided = row.resolvedAt ?? row.expiresAt;
  switch (row.state) {
    case "claimed":
      return [
        {
          term: copy.acceptedOn,
          at: row.claimedAt ?? row.createdAt,
          withTime: true,
        },
        { term: copy.confirmBefore, at: row.expiresAt, withTime: false },
      ];
    case "declined":
    case "reported":
      return [{ term: copy.declinedOn, at: decided, withTime: true }];
    case "sender_declined":
      return [{ term: copy.notConfirmedOn, at: decided, withTime: true }];
    case "revoked":
      return [{ term: copy.revokedOn, at: decided, withTime: true }];
    case "expired":
      return [{ term: copy.expiredOn, at: row.expiresAt, withTime: false }];
    default:
      return [{ term: copy.validUntil, at: row.expiresAt, withTime: false }];
  }
}

// Pending and claimed: the brief is still held, sealed, until the sender confirms the contact.
function isHeld(row: SentInvitationRow): boolean {
  return row.state === "pending" || row.state === "claimed";
}

function InvitationTag(props: { state: SentInvitationRow["state"] }) {
  const word = SENDER_WORDS[props.state];
  return (
    <Tag variant={word.variant} icon={word.icon}>
      {word.word}
    </Tag>
  );
}

function InvitationListRow(props: { row: SentInvitationRow }) {
  const { row } = props;
  const [fact] = invitationFacts(row);
  const title = row.hint === "" ? COPY.invitation.fallbackTitle : row.hint;
  return (
    <ListRow
      headingLevel={2}
      title={title}
      tag={<InvitationTag state={row.state} />}
      meta={
        <>
          <p>
            {COPY.sentOn} <Moment at={row.createdAt} withTime />
            <MetaTail>{characters(row.sizeChars)}</MetaTail>
          </p>
          {fact === undefined ? null : (
            <p>
              {fact.term} <Moment at={fact.at} withTime={fact.withTime} />
            </p>
          )}
        </>
      }
      action={
        <Button variant="secondary" href={`/envois/${row.id}`}>
          {COPY.action}
          <span class="sr-only">{COPY.invitation.viewHint(title)}</span>
        </Button>
      }
    />
  );
}

// The same page for an unknown id, a malformed id, another account's id and the recipient: one
// answer, no oracle. It names the signed-in address so that someone who opened a link with the
// wrong account sees why.
function notFound(c: Ctx, id: string, email: string | null): Promise<Response> {
  if (email === null) {
    return renderStatus(404, c.env.PRODUCT_NAME, {
      shell: "app",
      nav: { signedIn: false },
      copy: {
        heading: COPY.notFound.heading,
        body: COPY.notFound.bodySignedOut,
        action: COPY.notFound.signIn,
        actionHref: "/connexion",
      },
    });
  }
  return renderStatus(404, c.env.PRODUCT_NAME, {
    shell: "app",
    nav: SIGNED_IN,
    activeNav: "envoyes",
    copy: {
      heading: COPY.notFound.heading,
      body: COPY.notFound.body(email),
      action: COPY.notFound.switchAccount,
      actionPost: {
        path: "/deconnexion",
        next: MESSAGE_ID_PATTERN.test(id) ? `/envois/${id}` : undefined,
      },
    },
  });
}

// The one kind tag of a row after its state tag (D152): a replaced earlier version says so, a version
// says its number, then the kinds of the earlier phases.
function kindTag(row: SentRow): string {
  if (row.supersededAt !== null) {
    return COPY.replacedTag;
  }
  if (row.versionNo !== null) {
    return COPY.versionTag(row.versionNo);
  }
  if (row.isSkill) {
    return COPY.skill.tag;
  }
  if (row.readOnce) {
    return COPY.readOnceTag;
  }
  return row.viaList ? COPY.listTag : COPY.replyTag;
}

function ListPage(props: {
  productName: string;
  entries: SentEntry[];
  more: boolean;
  hasContact: boolean;
  held: boolean;
}) {
  const { entries, productName } = props;
  const ttl = fmtDuration(MESSAGE_TTL_MS);
  return (
    <Page
      title={COPY.title}
      productName={productName}
      shell="app"
      nav={SIGNED_IN}
      activeNav="envoyes"
    >
      <div class="flow-page">
        <h1>{COPY.title}</h1>
        <p>{fr(COPY.lead(ttl))}</p>
        <div class="actions">
          <Button variant="link" href="/briefs/nouveau">
            {COPY.writeBrief}
          </Button>
          <Button variant="link" href="/skills/envoyer">
            {COPY.sendSkill}
          </Button>
        </div>
        {props.held ? (
          <p>
            {fr(COPY.heldBefore)}
            <a href="/envois-en-attente">{COPY.heldLink}</a>
            {fr(COPY.heldAfter)}
          </p>
        ) : null}
        <Details summary={COPY.legendSummary}>
          <ul class="scope-list">
            {COPY.legend(productName, ttl).map((item) => (
              <li>{fr(item)}</li>
            ))}
          </ul>
        </Details>
        {entries.length === 0 ? (
          <section class="empty">
            <FigEmpty />
            <h2>{fr(COPY.emptyHeading)}</h2>
            <p>{fr(COPY.emptyBody)}</p>
            {props.hasContact ? null : (
              <>
                <p>{fr(COPY.emptyStart)}</p>
                <Button variant="primary" href="/contacts">
                  {COPY.emptyAction}
                </Button>
              </>
            )}
          </section>
        ) : (
          <>
            <ul class="rows">
              {entries.map((entry) => {
                if (entry.kind === "invitation") {
                  return <InvitationListRow row={entry.row} />;
                }
                const row = entry.row;
                const fact = dated(row);
                return (
                  <ListRow
                    headingLevel={2}
                    title={row.recipientEmail}
                    tag={
                      row.replyToId === null &&
                      !row.isSkill &&
                      !row.readOnce &&
                      !row.viaList &&
                      row.versionNo === null &&
                      row.supersededAt === null ? (
                        <StateTag state={row.state} />
                      ) : (
                        <div>
                          <StateTag
                            state={row.state}
                            skill={row.isSkill}
                            readOnce={row.readOnce}
                          />{" "}
                          <Tag>{kindTag(row)}</Tag>
                        </div>
                      )
                    }
                    meta={
                      <>
                        <p>
                          {COPY.sentOn} <Moment at={row.createdAt} withTime />
                          <MetaTail>{characters(row.sizeChars)}</MetaTail>
                        </p>
                        {row.replyToId ===
                        null ? null : row.replyParentCreatedAt === null ? (
                          <p>{fr(COPY.replyGone)}</p>
                        ) : (
                          <p>
                            {COPY.replyTo}{" "}
                            <Moment at={row.replyParentCreatedAt} />
                          </p>
                        )}
                        <p>
                          {fact.term}{" "}
                          <Moment at={fact.at} withTime={fact.withTime} />
                        </p>
                      </>
                    }
                    action={
                      <Button variant="secondary" href={`/envois/${row.id}`}>
                        {COPY.action}
                        <span class="sr-only"> vers {row.recipientEmail}</span>
                      </Button>
                    }
                  />
                );
              })}
            </ul>
            {props.more ? <p class="caption">{fr(COPY.limit)}</p> : null}
            <p class="caption">{COPY.timezone}</p>
          </>
        )}
      </div>
    </Page>
  );
}

export async function envoisGet(c: Ctx): Promise<Response> {
  const user = await requireUser(c, "/envois");
  if (user instanceof Response) {
    return user;
  }
  const { entries, more, hasContact } = await listSent(
    c.env.DB,
    user.id,
    Date.now(),
  );
  // The same count as the nav item of phase 4: a lookup that failed is null and shows nothing.
  const held = (currentPendingCount() ?? 0) >= 1;
  return renderPage(
    <ListPage
      productName={c.env.PRODUCT_NAME}
      entries={entries}
      more={more}
      hasContact={hasContact}
      held={held}
    />,
  );
}

// What the sender may do about the message, by state (D39). A message a Claude has received says
// why it cannot be recalled; one that is closed already says everything in its facts.
function RecallSection(props: { row: SentRow }) {
  const { row } = props;
  const copy = COPY.detail;
  // A skill has no recall: its withdrawal is its own act (decision S15, plan 09-09, UI-SPEC D145). The
  // action leads to its own confirmation page; a refused, retired or closed skill offers nothing.
  if (row.isSkill) {
    if (!row.withdrawable) {
      return null;
    }
    const withdraw = COPY.skill.withdraw;
    return (
      <section class="flow-section">
        <h2 id="retrait">{withdraw.heading}</h2>
        <p>
          {fr(
            row.installActive
              ? withdraw.installed(fmtDay(row.acceptedAt ?? row.createdAt))
              : withdraw.undecided,
          )}
        </p>
        <Button variant="secondary" href={`/envois/${row.id}/retirer`}>
          {withdraw.action}
        </Button>
      </section>
    );
  }
  if (row.recallable) {
    return (
      <section class="flow-section">
        <h2 id="rappel">{copy.recallHeading}</h2>
        <p>
          {fr(
            row.state === "accepted"
              ? copy.recallAccepted(fmtDay(row.acceptedAt ?? row.createdAt))
              : copy.recallDelivered,
          )}
        </p>
        <Button variant="secondary" href={`/envois/${row.id}/rappeler`}>
          {copy.recallAction}
        </Button>
      </section>
    );
  }
  // A read-once brief that was read has no « transmis à Claude » story: its read is on the facts.
  if (row.state === "read" && !row.readOnce) {
    return (
      <section class="flow-section">
        <h2 id="rappel">{copy.impossibleHeading}</h2>
        <p>
          {fr(
            copy.impossible(
              when(row.readAt ?? row.createdAt),
              fmtDay(row.expiresAt),
            ),
          )}
        </p>
      </section>
    );
  }
  return null;
}

type Opened = Extract<OpenedMessage, { ok: true }>;

// The facts of the identity card, in the order of the UI-SPEC: the name the recipient chose (only
// while they are an active contact), when, how big, the state and its dated facts, and « Texte »
// = « Effacé » for every closed message, whatever purged_at says.
function IdentityFacts(props: { row: SentRow }) {
  const { row } = props;
  const copy = COPY.detail;
  const skill = row.isSkill;
  const name = row.recipientName?.trim() ?? "";
  const open =
    (row.state === "delivered" ||
      row.state === "accepted" ||
      row.state === "read") &&
    !row.textErased;
  const items = [
    ...(row.recipientActive && name !== ""
      ? [
          {
            term: copy.nameLabel,
            detail: <UntrustedInline text={row.recipientName ?? ""} />,
          },
        ]
      : []),
    {
      term: COPY.sentOn,
      detail: <Moment at={row.createdAt} withTime />,
    },
    // The size of a skill is in its manifest, in bytes.
    ...(skill ? [] : [{ term: copy.size, detail: characters(row.sizeChars) }]),
    // D165: the number of a version and the way back to the one it replaced.
    ...(row.versionNo === null
      ? []
      : [
          {
            term: COPY.versionTerm,
            detail: (
              <>
                {`${row.versionNo}`}
                {row.versionPreviousId === null ? null : (
                  <MetaTail>
                    <a href={`/envois/${row.versionPreviousId}`}>
                      {COPY.versionPrevious}
                    </a>
                  </MetaTail>
                )}
              </>
            ),
          },
        ]),
    ...(row.viaList ? [{ term: COPY.listTerm, detail: COPY.listFact }] : []),
    {
      term: copy.state,
      detail: (
        <StateTag state={row.state} skill={skill} readOnce={row.readOnce} />
      ),
    },
    ...(row.state === "accepted" || row.state === "read"
      ? [
          {
            term: skill ? COPY.skill.installedOn : copy.acceptedOn,
            detail: <Moment at={row.acceptedAt ?? row.createdAt} withTime />,
          },
        ]
      : []),
    ...(row.state === "read" && !skill
      ? [
          row.readOnce
            ? {
                term: COPY.readOnceReadOn,
                detail: (
                  <>
                    <Moment at={row.readAt ?? row.createdAt} withTime />
                    {`, ${COPY.readOnceErased}`}
                  </>
                ),
              }
            : {
                term: copy.handedOn,
                detail: <Moment at={row.readAt ?? row.createdAt} withTime />,
              },
        ]
      : []),
    ...(row.state === "refused"
      ? [
          {
            term: skill ? COPY.skill.refusedOn : copy.refusedOn,
            detail: <Moment at={row.refusedAt ?? row.createdAt} withTime />,
          },
        ]
      : []),
    ...(row.state === "recalled"
      ? [
          {
            term: skill ? COPY.skill.retiredOn : copy.recalledOn,
            detail: <Moment at={row.recalledAt ?? row.createdAt} withTime />,
          },
        ]
      : []),
    ...(row.state === "expired"
      ? [{ term: copy.expiredOn, detail: <Moment at={row.expiresAt} /> }]
      : []),
    ...(open
      ? [{ term: copy.readableUntil, detail: <Moment at={row.expiresAt} /> }]
      : [{ term: copy.text, detail: copy.erased }]),
  ];
  return <DefinitionList items={items} />;
}

function IdentityCard(props: { row: SentRow; productName: string }) {
  const { row, productName } = props;
  return (
    <Card>
      <p class="caption">
        {row.isSkill ? COPY.skill.sentTo : COPY.detail.sentTo}
      </p>
      <p class="account-name">{row.recipientEmail}</p>
      <p class="caption">{fr(COPY.detail.verifiedBy(productName))}</p>
      <IdentityFacts row={row} />
    </Card>
  );
}

function TextSection(props: {
  row: SentRow;
  productName: string;
  opened: Opened | null;
}) {
  const { row, productName, opened } = props;
  const copy = COPY.detail;
  if (
    opened === null &&
    row.supersededAt !== null &&
    (row.state === "delivered" ||
      row.state === "accepted" ||
      row.state === "read")
  ) {
    // An earlier version whose text an accepted newer one erased (D165): the day and the version,
    // nothing of the text.
    return (
      <section class="flow-section">
        <h2 id="texte">{copy.textHeading}</h2>
        <p>
          {fr(COPY.versionErased(fmtDay(row.supersededAt), row.supersededByNo))}
        </p>
      </section>
    );
  }
  if (opened === null) {
    const sentence = row.isSkill
      ? row.state === "refused"
        ? COPY.skill.unavailableRefused
        : row.state === "recalled"
          ? row.installActive
            ? COPY.skill.unavailableRetiredKept(productName)
            : COPY.skill.unavailableRetired(productName)
          : row.textErased
            ? COPY.skill.unavailableErased(productName)
            : COPY.skill.unavailableExpired(productName)
      : row.state === "refused"
        ? copy.unavailableRefused
        : row.state === "recalled"
          ? copy.unavailableRecalled(productName)
          : copy.unavailableExpired(productName);
    return (
      <section class="flow-section">
        <h2 id="texte">{copy.textHeading}</h2>
        <p>{fr(sentence)}</p>
      </section>
    );
  }
  if (opened.content.kind === "skill") {
    // A skill is a file: its manifest (the SHA-256 the server computed, with the one copy button) and
    // its numbered raw text, worded for its own sender. Nothing is rendered or followed.
    const text = opened.content.skill.text;
    const invisibleInSkill = countInvisible(text);
    return (
      <>
        {invisibleInSkill === 0 ? null : (
          <Alert kind="warn" lead={fr(copy.invisibleLead(invisibleInSkill))}>
            {fr(copy.invisibleBody)}
          </Alert>
        )}
        <section class="flow-section">
          <h2 id="texte">{COPY.skill.textHeading}</h2>
          <p>{fr(COPY.skill.textLine)}</p>
          <SkillManifest
            sizeBytes={opened.sizeBytes}
            sha256={row.contentSha256}
            productName={productName}
            copyId="empreinte-envoi"
          />
          <SkillSource text={text} label={COPY.skill.sourceLabel} />
        </section>
      </>
    );
  }
  const parts = contentParts(opened.content, {
    brief: copy.partLabels,
    reply: REPLY_PART_LABEL,
  });
  const invisible = parts.reduce(
    (total, part) => total + countInvisible(part.text),
    0,
  );
  return (
    <>
      {invisible === 0 ? null : (
        <Alert kind="warn" lead={fr(copy.invisibleLead(invisible))}>
          {fr(copy.invisibleBody)}
        </Alert>
      )}
      <section class="flow-section">
        <h2 id="texte">{copy.textHeading}</h2>
        <p>{fr(copy.textLine)}</p>
        <UntrustedBlock author="self-claude" parts={parts} />
      </section>
    </>
  );
}

function HashSection(props: { row: SentRow }) {
  const copy = COPY.detail;
  return (
    <section class="flow-section">
      <h2 id="empreinte">{copy.hashHeading}</h2>
      <CommandBlock
        label={copy.hashLabel}
        text={props.row.contentSha256}
        hint={copy.hashHint}
        id="empreinte-envoi"
        copy
        copyWhat="l'empreinte du reçu d'envoi"
      />
      <p>{fr(copy.hashSentence)}</p>
    </section>
  );
}

// The actions of a brief and how far the recipient is (plan 10-10, UI-SPEC D165, G21). Without the
// recipient's consent the section is one sentence: no count, no date, no state of any action. With
// it, the count, the date of the last change and each action « faite » or « à faire », with the text
// while the sender's text is still shown and the number only once it was erased.
function ActionsSection(props: {
  row: SentRow;
  progress: SenderProgress | null;
  // The actions as sent, while the text of the message is shown; empty once it was erased.
  texts: readonly string[];
}) {
  const { row, progress, texts } = props;
  return (
    <section class="flow-section">
      <h2 id="actions">{COPY.actionsHeading}</h2>
      {progress === null ? (
        <p>
          {fr(
            row.state === "recalled" ||
              row.state === "expired" ||
              row.supersededAt !== null
              ? COPY.actionsClosed
              : COPY.actionsNotShared(row.recipientEmail),
          )}
        </p>
      ) : (
        <>
          <p>
            {fr(
              COPY.actionsCount(progress.done.length, progress.total) +
                (progress.updatedAt === null
                  ? ""
                  : COPY.actionsUpdated(
                      fmtDay(progress.updatedAt),
                      fmtTime(progress.updatedAt),
                    )),
            )}
          </p>
          <ol>
            {Array.from({ length: progress.total }, (_, index) => {
              const position = index + 1;
              const text =
                texts.length === progress.total ? texts[index] : null;
              const state = progress.done.includes(position)
                ? COPY.actionDone
                : COPY.actionTodo;
              return (
                <li>
                  {text === null || text === undefined
                    ? `Action ${position}`
                    : [`${position}. `, ...markInvisible(text)]}
                  {fr(` : ${state}`)}
                </li>
              );
            })}
          </ol>
        </>
      )}
    </section>
  );
}

function DetailPage(props: {
  productName: string;
  row: SentRow;
  flash: string | undefined;
  // The text that was sent, proven intact; null when the state shows none.
  opened: Opened | null;
  // The messages of the thread the sender sent or received, oldest first (empty when none).
  thread: readonly ThreadItem[];
  // The progress on the actions, null unless the recipient shares it (plan 10-10).
  progress: SenderProgress | null;
  // The brief can receive a new version (plan 10-11): the sender's own, open, latest of its chain, not
  // read once, with its text shown and proven.
  canVersion: boolean;
}) {
  const { row, productName, opened } = props;
  const copy = COPY.detail;
  const actionTexts =
    opened !== null &&
    opened.content.kind === "brief" &&
    opened.content.actions !== undefined
      ? opened.content.actions
      : [];
  const flash = isFlashKey(props.flash) ? COPY.flash[props.flash] : undefined;
  // A skill's manifest and text share one section; its page is short enough to need no jump links.
  const skillShown = row.isSkill && opened !== null;
  const title = row.isSkill ? COPY.skill.title : copy.title;
  const jumpLinks = [
    ...(row.recallable ? [{ href: "#rappel", label: copy.jumpRecall }] : []),
    { href: "#texte", label: copy.jumpText },
    { href: "#empreinte", label: copy.jumpHash },
  ];
  return (
    <Page
      title={title}
      productName={productName}
      shell="app"
      nav={SIGNED_IN}
      activeNav="envoyes"
    >
      <div class="flow-page">
        <h1>{title}</h1>
        {flash ? (
          <Alert kind={flash.kind}>{fr(flash.text(productName))}</Alert>
        ) : null}
        <IdentityCard row={row} productName={productName} />
        <ThreadList
          heading={
            row.replyToId !== null
              ? COPY.threadOfReply
              : row.versionNo !== null
                ? COPY.threadOfVersion
                : COPY.threadOfMessage
          }
          items={props.thread}
        />
        <RecallSection row={row} />
        {opened === null || row.isSkill ? null : (
          <JumpLinks links={jumpLinks} />
        )}
        {row.readOnce ? (
          <Alert kind="info">{fr(COPY.readOnceNotice)}</Alert>
        ) : (
          <TextSection row={row} productName={productName} opened={opened} />
        )}
        {row.actionCount > 0 && row.acceptedAt !== null ? (
          <ActionsSection
            row={row}
            progress={props.progress}
            texts={actionTexts}
          />
        ) : null}
        {skillShown || row.readOnce ? null : <HashSection row={row} />}
        <div class="actions">
          {props.canVersion ? (
            <Button
              variant="secondary"
              href={`/briefs/nouveau?version_de=${row.id}`}
            >
              {COPY.newVersion}
            </Button>
          ) : null}
          <Button variant="link" href="/envois">
            {copy.back}
          </Button>
        </div>
      </div>
    </Page>
  );
}

// The text cannot be shown: the recomputed hash differs from the receipt, or the Vault cannot open
// the content. Nothing of the message is rendered but its recipient and, while the state allows
// it, the recall: a damaged message can still be taken back.
function CorruptedPage(props: { productName: string; row: SentRow }) {
  const { row, productName } = props;
  const copy = COPY.detail;
  return (
    <Page
      title={copy.title}
      productName={productName}
      shell="app"
      nav={SIGNED_IN}
      activeNav="envoyes"
    >
      <div class="flow-page">
        <h1>{fr(copy.corrupted.heading)}</h1>
        <p>
          {fr(row.isSkill ? COPY.skill.corruptedBody : copy.corrupted.body)}
        </p>
        <IdentityCard row={row} productName={productName} />
        <RecallSection row={row} />
        <HashSection row={row} />
        <div class="actions">
          <Button variant="link" href="/envois">
            {copy.back}
          </Button>
        </div>
      </div>
    </Page>
  );
}

// The detail of an invitation whose brief is not released: where it stands in the sender's own
// words, and the way to the share page. There is nothing to recall (the retire of the share page
// replaces the recall before the confirmation), no text to show and no receipt to compare: the
// held brief is sealed, and nothing here reads it.
function InvitationDetailPage(props: {
  productName: string;
  row: SentInvitationRow;
}) {
  const { row, productName } = props;
  const copy = COPY.invitation;
  const held = isHeld(row);
  return (
    <Page
      title={COPY.detail.title}
      productName={productName}
      shell="app"
      nav={SIGNED_IN}
      activeNav="envoyes"
    >
      <div class="flow-page">
        <h1>{COPY.detail.title}</h1>
        <Card>
          <p class="caption">{copy.sentTo}</p>
          <p class="account-name">
            {row.hint === "" ? copy.fallbackTitle : row.hint}
          </p>
          <p class="caption">{fr(copy.notContact)}</p>
          <DefinitionList
            items={[
              {
                term: COPY.sentOn,
                detail: <Moment at={row.createdAt} withTime />,
              },
              { term: COPY.detail.size, detail: characters(row.sizeChars) },
              {
                term: COPY.detail.state,
                detail: <InvitationTag state={row.state} />,
              },
              ...invitationFacts(row).map((fact) => ({
                term: fact.term,
                detail: <Moment at={fact.at} withTime={fact.withTime} />,
              })),
              ...(held
                ? []
                : [{ term: COPY.detail.text, detail: COPY.detail.erased }]),
            ]}
          />
        </Card>
        <section class="flow-section">
          <h2 id="invitation">{copy.heading}</h2>
          {held ? <p>{fr(copy.retained)}</p> : null}
          <Button variant="secondary" href={`/partager/${row.invitationId}`}>
            {copy.view}
          </Button>
        </section>
        <div class="actions">
          <Button variant="link" href="/envois">
            {COPY.detail.back}
          </Button>
        </div>
      </div>
    </Page>
  );
}

// Delivered, accepted and read messages show their text; every other state has none to show.
function showsText(row: SentRow): boolean {
  // The sender never sees the text of a read-once brief (plan 10-05, D165, T-10-22).
  if (row.readOnce) {
    return false;
  }
  return (
    (row.state === "delivered" ||
      row.state === "accepted" ||
      row.state === "read") &&
    !row.textErased
  );
}

export async function envoiGet(c: Ctx): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, `/envois/${id}`);
  if (user instanceof Response) {
    // A malformed id is a 404 for anyone; a valid one sends a visitor to the sign-in page.
    return MESSAGE_ID_PATTERN.test(id) ? user : notFound(c, id, null);
  }
  const now = Date.now();
  let row = await getSentView(c.env.DB, id, user.id, now);
  if (row === null) {
    // No message of this id: the brief of an invitation that is not released yet has none.
    const invitation = await getSentInvitation(c.env.DB, id, user.id, now);
    return invitation === null
      ? notFound(c, id, user.email)
      : renderPage(
          <InvitationDetailPage
            productName={c.env.PRODUCT_NAME}
            row={invitation}
          />,
        );
  }
  const productName = c.env.PRODUCT_NAME;
  let opened: Opened | null = null;
  if (showsText(row)) {
    const ring = await keyringFromEnv(c.env).catch(() => null);
    const read = ring === null ? null : await readAccepted(c.env.DB, ring, id);
    if (read?.ok && read.recomputedSha256 === row.contentSha256) {
      opened = read;
    } else {
      // A recall or an expiry may have landed between the two reads: look once more, and only an
      // open message that still cannot be proven intact is an error.
      const again = await getSentView(c.env.DB, id, user.id, Date.now());
      if (again === null) {
        return notFound(c, id, user.email);
      }
      row = again;
      if (showsText(row)) {
        return renderPage(
          <CorruptedPage productName={productName} row={row} />,
          {
            status: 500,
          },
        );
      }
    }
  }
  const thread = await threadFor(c.env.DB, id, user.id, Date.now());
  // The progress on the actions, read only through progressForSender: the recipient's consent is in
  // its WHERE (T-10-46).
  const progress =
    row.actionCount > 0 && row.acceptedAt !== null
      ? await progressForSender(c.env.DB, id, user.id, Date.now())
      : null;
  // A new version is offered only where the composer would accept it (versionEligibility, the same
  // read) and the text it prefills is shown and proven on this page.
  const canVersion =
    opened !== null &&
    !row.isSkill &&
    (await versionEligibility(c.env.DB, id, user.id, Date.now()))
      ?.open_latest === 1;
  return renderPage(
    <DetailPage
      productName={productName}
      row={row}
      flash={c.req.query("msg")}
      opened={opened}
      thread={thread}
      progress={progress}
      canVersion={canVersion}
    />,
  );
}

function ConfirmPage(props: { productName: string; row: SentRow }) {
  const { row, productName } = props;
  const copy = COPY.confirm;
  const accepted = row.state === "accepted";
  const acceptedDay = fmtDay(row.acceptedAt ?? row.createdAt);
  return (
    <Page title={copy.title} productName={productName} shell="focus">
      <div class="flow-page">
        <h1>{copy.heading}</h1>
        <Card>
          <p class="caption">{copy.sentTo}</p>
          <p class="account-name">{row.recipientEmail}</p>
          <p class="caption">{fr(COPY.detail.verifiedBy(productName))}</p>
          <DefinitionList
            items={[
              {
                term: COPY.sentOn,
                detail: <Moment at={row.createdAt} withTime />,
              },
              { term: COPY.detail.size, detail: characters(row.sizeChars) },
              {
                term: COPY.detail.state,
                detail: <StateTag state={row.state} />,
              },
              ...(accepted
                ? [
                    {
                      term: COPY.detail.acceptedOn,
                      detail: (
                        <Moment at={row.acceptedAt ?? row.createdAt} withTime />
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </Card>
        <section class="consequences">
          <h2>{copy.consequences}</h2>
          <ul class="scope-list">
            <li>
              {fr(
                accepted
                  ? copy.firstAccepted(acceptedDay)
                  : copy.firstDelivered,
              )}
            </li>
            {copy.common(productName).map((item) => (
              <li>{fr(item)}</li>
            ))}
          </ul>
        </section>
        <p class="verify">{fr(copy.verify)}</p>
        <div class="actions actions--pair">
          <Button variant="secondary" href={`/envois/${row.id}`}>
            {copy.keep}
          </Button>
          <form method="post" action={`/envois/${row.id}/rappeler`}>
            <Button variant="danger">{copy.recall}</Button>
          </form>
        </div>
      </div>
    </Page>
  );
}

// The confirmation, never a write. Not recallable any more (read, refused, recalled, expired):
// back to the message, whose recall section says why.
export async function rappelerGet(c: Ctx): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, `/envois/${id}/rappeler`);
  if (user instanceof Response) {
    return MESSAGE_ID_PATTERN.test(id) ? user : notFound(c, id, null);
  }
  const row = await getSentView(c.env.DB, id, user.id, Date.now());
  if (row === null) {
    // An invitation is not recalled: its page says what the sender can do.
    return (await getSentInvitation(c.env.DB, id, user.id, Date.now())) === null
      ? notFound(c, id, user.email)
      : redirect(`/envois/${id}`, 303);
  }
  if (!row.recallable) {
    return redirect(`/envois/${id}`, 303);
  }
  return renderPage(<ConfirmPage productName={c.env.PRODUCT_NAME} row={row} />);
}

// Same origin first (nothing else is read before it), then the session, then the id. The sender is
// part of the recall statement itself; whatever it changes or not, the answer is a redirect to the
// message, which shows what the server committed (decision P15). A malformed id gets the 404 page
// directly: no unvalidated id ever reaches a Location header.
export async function rappelerPost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    logEvent({ event: "message_recall", recallOutcome: "origin_refused" });
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, `/envois/${id}/rappeler`);
  if (user instanceof Response) {
    return MESSAGE_ID_PATTERN.test(id) ? user : notFound(c, id, null);
  }
  if (!MESSAGE_ID_PATTERN.test(id)) {
    return notFound(c, id, user.email);
  }
  const result = await recallMessage(c.env.DB, id, user.id, Date.now());
  logEvent({ event: "message_recall", recallOutcome: result.outcome });
  if (
    result.outcome === "not_found" &&
    (await getSentInvitation(c.env.DB, id, user.id, Date.now())) !== null
  ) {
    // The brief of an invitation is not a message yet: nothing was recalled, and the page of the
    // invitation says where it stands, with no flash of a failed recall.
    return redirect(`/envois/${id}`, 303);
  }
  return redirect(
    result.changed
      ? `/envois/${id}?msg=rappele`
      : `/envois/${id}?msg=rappel-impossible`,
    303,
  );
}

// The confirmation of a skill withdrawal (plan 09-09, UI-SPEC D145, P83): focus shell, the safe button
// first. What it promises is what the batch does: an e-mail only when an install holds the skill.
function WithdrawPage(props: { productName: string; row: SentRow }) {
  const { row, productName } = props;
  const copy = COPY.skill.withdraw;
  return (
    <Page title={copy.title} productName={productName} shell="focus">
      <div class="flow-page">
        <h1>{copy.confirmHeading}</h1>
        <Card>
          <p class="caption">{copy.sentTo}</p>
          <p class="account-name">{row.recipientEmail}</p>
          <p class="caption">{fr(COPY.detail.verifiedBy(productName))}</p>
          <DefinitionList
            items={[
              {
                term: COPY.sentOn,
                detail: <Moment at={row.createdAt} withTime />,
              },
              {
                term: COPY.detail.state,
                detail: <StateTag state={row.state} skill />,
              },
            ]}
          />
        </Card>
        <p>
          {fr(
            row.installActive
              ? copy.installedBody(row.recipientEmail, productName)
              : copy.undecidedBody(productName),
          )}
        </p>
        <div class="actions actions--pair">
          <Button variant="secondary" href={`/envois/${row.id}`}>
            {copy.keep}
          </Button>
          <form method="post" action={`/envois/${row.id}/retirer`}>
            <Button variant="primary">{copy.confirm}</Button>
          </form>
        </div>
      </div>
    </Page>
  );
}

// The confirmation, never a write. Only a skill of this sender that can still be withdrawn gets the
// page; a brief, a reply, a stranger's message, an unknown or a malformed id are the same 404 (the
// brief and the reply keep « Rappeler »). A skill that is closed already goes back to its message.
export async function retirerSkillGet(c: Ctx): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, `/envois/${id}/retirer`);
  if (user instanceof Response) {
    return MESSAGE_ID_PATTERN.test(id) ? user : notFound(c, id, null);
  }
  const row = await getSentView(c.env.DB, id, user.id, Date.now());
  if (row === null || !row.isSkill || row.replyToId !== null) {
    return notFound(c, id, user.email);
  }
  if (!row.withdrawable) {
    return redirect(`/envois/${id}`, 303);
  }
  return renderPage(
    <WithdrawPage productName={c.env.PRODUCT_NAME} row={row} />,
  );
}

// Same origin first (nothing else is read before it), then the session, then the id. The sender is in
// the statement itself; whatever it changes or not, the answer is a redirect to the message, which
// shows what the server committed. The e-mail, when one was queued, is sent after the answer.
export async function retirerSkillPost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, `/envois/${id}/retirer`);
  if (user instanceof Response) {
    return MESSAGE_ID_PATTERN.test(id) ? user : notFound(c, id, null);
  }
  if (!MESSAGE_ID_PATTERN.test(id)) {
    return notFound(c, id, user.email);
  }
  const result = await withdrawSkill(c.env.DB, {
    messageId: id,
    senderId: user.id,
    now: Date.now(),
  });
  logEvent({ event: "skill_withdraw", skillWithdrawOutcome: result.outcome });
  if (result.outcome === "not_found") {
    return notFound(c, id, user.email);
  }
  if (result.outcome === "already_closed") {
    return redirect(`/envois/${id}?msg=retrait-impossible`, 303);
  }
  if (result.notificationId !== null) {
    logEvent({
      event: "notification",
      notifyKind: "skill_withdrawn",
      notifyOutcome: "queued",
    });
    c.executionCtx.waitUntil(
      dispatchNotification(c.env, result.notificationId),
    );
    return redirect(`/envois/${id}?msg=retiree`, 303);
  }
  return redirect(`/envois/${id}?msg=retiree-non-installee`, 303);
}
