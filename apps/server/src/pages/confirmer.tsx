// The outbound confirmation page (UI-SPEC P18, plans 04-01 and 04-07). After a read of third-party
// content, the user's Claude asked to send something and the server held it: nothing leaves until a
// human, signed in on the web, sees to whom and exactly what, and decides. The owner of the held
// request only: another account, an unknown id and a malformed id are the same 404 (T-04-08).
// GET never writes (link scanners and previews fetch it) except to close a request past its
// validity; both decisions are same-origin POSTs and the stored payload is the only thing ever
// sent. The page proves the hash of the text before showing any byte of it (T-04-34), puts the
// safe choice first and adds no shortcut around the confirmation (D27, D34, D35).

import {
  briefDigest,
  CANON_VERSION,
  canonicalBriefMarkdown,
  canonicalContent,
  diffLines,
  type MessageContent,
  scanSkill,
  validateSkill,
} from "@relay/shared";
import type { Context } from "hono";
import type { Child } from "hono/jsx";
import { isSameOriginPost } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import { INVITE_LIMITS, invitationsOpen } from "../core/invite/config.ts";
import { createHeldInvitation } from "../core/invite/create.ts";
import {
  addressHmac,
  inviteKeys,
  isAcceptableAddress,
} from "../core/invite/crypto.ts";
import {
  confirmListSend,
  type ListConfirmResult,
  listSendOutcomes,
  type MemberStatus,
} from "../core/list-send.ts";
import { dispatchNotification } from "../core/notify.ts";
import {
  cancelPending,
  fmtDuration,
  getPendingView,
  isPendingId,
  markRecipientInvalid,
  type PendingView,
  TAINT_TTL_MS,
} from "../core/policy/egress.ts";
import {
  admitAndCommit,
  CAP_NUMBER,
  type CapCode,
} from "../core/policy/limits.ts";
import { dispatchArrivalPush } from "../core/push.ts";
import { prepareReply } from "../core/reply.ts";
import {
  getListForOwner,
  type ListMember,
  membersDigest,
} from "../core/send-list.ts";
import { prepareSend } from "../core/send-message.ts";
import { prepareSkill } from "../core/skill.ts";
import {
  activeInstallNotice,
  type InstallNotice,
} from "../core/skill-install.ts";
import { prepareVersion, previousCanonicalOf } from "../core/version.ts";
import { type LogEvent, logEvent } from "../log.ts";
import { contentParts, REPLY_PART_LABEL } from "../read/content-parts.ts";
import {
  Alert,
  Button,
  Card,
  CommandBlock,
  countInvisible,
  DefinitionList,
  Details,
  EmailAddress,
  SkillDiff,
  SkillFlags,
  SkillManifest,
  SkillSource,
  UntrustedBlock,
  UntrustedInline,
} from "../ui/components.tsx";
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
import { type Keyring, keyringFromEnv } from "../vault/vault.ts";
import { Moment, redirect, requireUser } from "./contacts.tsx";
import { optionFactItems } from "./option-facts.tsx";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;
type PendingDecision = NonNullable<LogEvent["pendingDecision"]>;
type OpenView = Extract<PendingView, { kind: "pending" }>;
type InvitationView = Extract<PendingView, { kind: "invitation" }>;
type DecidedView = Extract<PendingView, { kind: "decided" }>;
type ListOpenView = Extract<PendingView, { kind: "list" }>;

// One static title for every variant: neither the recipient nor any text reaches <title>.
const PAGE_TITLE = "Confirmer un envoi";
const SIGNED_IN: NavState = { signedIn: true };

// Where a decision lands: the list of held sends, with the sentence that says what happened
// (UI-SPEC P18b). The request itself is shown again only when it has expired.
const BACK = {
  confirmed: "/envois-en-attente?msg=envoye",
  cancelled: "/envois-en-attente?msg=annule",
  handled: "/envois-en-attente?msg=deja-traite",
} as const;

const COPY = {
  heading: "Confirmer cet envoi ?",
  lead: (product: string) =>
    `Votre Claude a lu un message reçu, puis a demandé cet envoi. Après chaque lecture, ${product} attend votre accord : rien ne part tant que vous n'avez pas confirmé.`,
  destinedTo: "Cet envoi est destiné à",
  verifiedBy: (product: string) => `Adresse vérifiée par ${product}`,
  nameLabel: "Nom choisi par ce contact, non vérifié",
  contactSince: "Dans vos contacts depuis le",
  sourceSender: "Après la lecture d'un message de",
  preparedOn: "Préparé le",
  validUntil: "Valable jusqu'au",
  size: "Taille",
  sameSender: {
    lead: "Ce contact est l'expéditeur du message que votre Claude a lu.",
    body: "Votre Claude propose de lui renvoyer ce texte. Vérifiez qu'il ne contient rien que vous ne souhaitiez lui transmettre.",
  },
  invisible: {
    lead: (count: number) =>
      `Ce texte contient ${fmtInt(count)} ${plural(count, "caractère invisible", "caractères invisibles")}.`,
    body: "Certains peuvent changer le sens de lecture du texte. Ils sont signalés par des repères comme [U+202E] dans le texte ci-dessous. Le texte envoyé sera identique à l'original, sans ces repères.",
  },
  // D163 (plan 10-04): the read-once notice, before the send.
  readOnce: {
    lead: "Lecture unique.",
    body: (product: string) =>
      `Après sa première lecture, le texte sera effacé de ${product}. Vous ne pourrez pas le relire non plus.`,
  },
  textHeading: "Texte qui serait envoyé",
  textLine:
    "Voici le texte exact, tel qu'il partirait. Votre Claude l'a rédigé après une lecture : il peut reprendre des éléments d'un message reçu. Les liens ne sont pas cliquables et les images ne sont pas chargées.",
  partLabels: {
    title: "Titre",
    objective: "Objectif",
    context: "Contexte",
    decisions: "Décisions",
    constraints: "Contraintes",
    openQuestions: "Questions ouvertes",
  },
  technical: {
    summary: "Détails techniques",
    label: "Empreinte SHA-256 du texte",
    hint: "Touchez l'empreinte ou cliquez dessus pour la sélectionner, puis copiez-la.",
    sentence:
      "Cette empreinte figurera dans le reçu de l'envoi et sera la même chez votre contact : si une seule lettre change, elle change aussi.",
  },
  consequencesHeading: "Ce qui se passe ensuite",
  ifConfirm: (email: string) =>
    `Si vous confirmez : le message part vers ${email}, exactement comme il est affiché. Il ne peut plus être modifié, et votre contact doit l'accepter avant de pouvoir le lire.`,
  ifCancel: "Si vous annulez : rien n'est envoyé et cette demande est fermée.",
  ifNothing: (when: string) =>
    `Si vous ne faites rien : la demande expire le ${when} et rien n'est envoyé.`,
  decision: (size: string, email: string) =>
    `Vous confirmez l'envoi de ce texte (${size}) à ${email}.`,
  cancel: "Annuler l'envoi",
  confirm: "Confirmer l'envoi",
  account: (email: string) => `Vous êtes connecté(e) avec ${email}.`,
  switchAccount: "Ce n'est pas vous ? Changer de compte",
  why: {
    summary: "Pourquoi cette confirmation ?",
    body: (window: string) =>
      `Le texte d'un message reçu peut contenir des consignes écrites pour votre Claude. Nous ne pouvons pas savoir si c'est le cas ici. C'est pourquoi, pendant ${window} après chaque lecture, vos envois attendent votre confirmation sur cette page. Aucun outil du service ne peut la donner à votre place. Un agent qui pilote votre navigateur reste toutefois une limite connue de ce contrôle.`,
    link: "Lire les limites de ce contrôle",
  },
  // The installed received skill (plan 09-08, UI-SPEC D144): the notice on every variant, the line
  // towards the author of an install, and the wording of a hold that no read explains. The brief and
  // invitation variants swap their « pourquoi » body and, when no read happened, their lead and the
  // line above the text, which would otherwise claim a read that did not take place.
  installed: {
    notice:
      "Une skill reçue est installée sur votre compte : chaque envoi depuis votre Claude passe par cette page tant que vous ne l'avez pas marquée retirée de votre Claude.",
    link: "Voir vos skills reçues",
    author:
      "Cette personne vous a envoyé une skill que vous avez installée. Une skill peut demander à votre Claude de renvoyer des informations à son auteur.",
    whyBody:
      "Une skill reçue est installée sur votre compte. Elle peut donner des consignes à votre Claude à tout moment : c'est pourquoi chaque envoi attend votre confirmation sur cette page tant qu'elle n'est pas marquée retirée de votre Claude. Aucun outil du service ne peut la donner à votre place.",
    lead: (product: string) =>
      `Votre Claude a demandé cet envoi. ${product} attend votre accord pour chaque envoi : rien ne part tant que vous n'avez pas confirmé.`,
    textLine:
      "Voici le texte exact, tel qu'il partirait. Votre Claude l'a rédigé : il peut reprendre des éléments d'un message ou d'une skill reçus. Les liens ne sont pas cliquables et les images ne sont pas chargées.",
  },
  timezone: "Heures de Paris.",
  recipient: "Destinataire",
  notFound: {
    heading: "Cet envoi est introuvable",
    body: (email: string) =>
      `Il n'existe pas, ou il n'est pas lié au compte ${email}. Si vous avez plusieurs comptes, connectez-vous avec celui de votre Claude.`,
    bodySignedOut:
      "Il n'existe pas, ou il n'est pas lié à ce compte. Si vous avez plusieurs comptes, connectez-vous avec celui de votre Claude.",
    switchAccount: "Changer de compte",
    signIn: "Se connecter",
  },
  decided: {
    confirmed: {
      heading: "Cet envoi a déjà été confirmé",
      body: (when: string) =>
        `Il est parti le ${when}. Il n'y a plus rien à faire.`,
      bodyNoDate: "Il est parti. Il n'y a plus rien à faire.",
    },
    refused: {
      heading: "Cet envoi a été annulé",
      body: "Rien n'est parti. Si vous en avez encore besoin, demandez à votre Claude de le préparer à nouveau.",
    },
    expired: {
      heading: "Cette demande a expiré",
      body: (when: string) =>
        `Elle n'était valable que jusqu'au ${when}. Rien n'est parti. Demandez à votre Claude de préparer l'envoi à nouveau.`,
    },
    back: "Retour aux messages",
  },
  // 409 at the confirmation: a cap of the account refuses the send, the request stays open.
  cap: {
    lead: "L'envoi n'a pas pu partir.",
    sentence: {
      limite_envois_heure: (n: string) =>
        `Votre compte a atteint sa limite de ${n} envois par heure.`,
      limite_envois_jour: (n: string) =>
        `Votre compte a atteint sa limite de ${n} envois par jour.`,
      limite_destinataires_jour: (n: string) =>
        `Votre compte a atteint sa limite de ${n} destinataires différents par jour.`,
      limite_destinataire: (n: string) =>
        `Votre compte a atteint sa limite de ${n} envois par jour vers ce contact.`,
      limite_en_attente_destinataire: (n: string) =>
        `${n} messages de votre compte attendent déjà l'acceptation de ce contact.`,
    },
    retry: (from: string) =>
      `Rien n'est parti. Vous pourrez confirmer à nouveau à partir de ${from}, tant que cette demande reste valable.`,
    waiting:
      "Rien n'est parti. Vous pourrez confirmer à nouveau quand ce contact aura traité vos messages, tant que cette demande reste valable.",
    expired:
      "Rien n'est parti. Cette demande aura expiré : demandez à votre Claude de préparer l'envoi à nouveau.",
  },
  // The invitation variant (plan 06-09, UI-SPEC /confirmer delta): a send to an address that is no
  // contact. Everything not listed here is the phase-4 copy above.
  invitation: {
    unverified: "Adresse indiquée par votre Claude, non vérifiée",
    warning: {
      lead: "Cette adresse n'est pas dans vos contacts.",
      body: "Votre Claude propose de lui envoyer ce texte sous forme d'invitation. Vérifiez que vous connaissez cette adresse : la personne qui la contrôle pourra lire le texte une fois que vous aurez aussi confirmé le contact.",
    },
    ifConfirm: (product: string) =>
      `Si vous confirmez : une invitation contenant ce texte est créée pour cette adresse, et le lien à transmettre s'affiche. ${product} n'écrit pas à cette adresse : c'est vous qui transmettez le lien. La personne devra prouver qu'elle contrôle l'adresse, puis vous confirmerez le contact avant qu'elle puisse lire le texte.`,
    decision: (size: string, address: string) =>
      `Vous confirmez l'invitation de ${address} avec ce texte (${size}).`,
    decided: (when: string) =>
      `L'invitation a été créée le ${when}. Son lien figure dans la rubrique « Contacts ».`,
    decidedNoDate:
      "L'invitation a été créée. Son lien figure dans la rubrique « Contacts ».",
    // The limits at confirmation (lead « L'envoi n'a pas pu partir. ») and their closing sentences.
    cap: {
      limite_invitations_jour: (n: string) =>
        `Votre compte a atteint sa limite de ${n} invitations sur 24 heures.`,
      limite_invitations_nouveau_compte: (n: string) =>
        `Votre compte, créé il y a moins de 24 heures, a atteint sa limite de ${n} invitations.`,
      limite_invitations_en_attente: (n: string) =>
        `${n} de vos invitations attendent déjà une réponse.`,
      limite_invitations_service:
        "Les invitations ne sont pas disponibles pour votre compte pour le moment.",
      invitations_pas_ouvertes: "Les invitations ne sont pas encore ouvertes.",
      retryFrom: (from: string) =>
        `Rien n'est parti. Vous pourrez confirmer à nouveau à partir du ${from}, tant que cette demande reste valable.`,
      noneLeft: "Rien n'est parti.",
      openClosing:
        "Rien n'est parti. Retirez une invitation en attente depuis « Contacts », ou attendez qu'elle soit acceptée ou qu'elle expire.",
    },
  },
  // The reply variant (plan 08-03, UI-SPEC D125): a held reply to a message the person received.
  // Everything not listed here is the copy above.
  reply: {
    heading: "Confirmer cette réponse ?",
    lead: (product: string) =>
      `Votre Claude a préparé cette réponse. ${product} attend votre accord pour chaque réponse : rien ne part tant que vous n'avez pas confirmé.`,
    // Every reply is held (quick fix M1, 2026-12-02), read or not: the « why » text says so.
    whyBody:
      "Une réponse part toujours vers l'auteur du message reçu. Si ce message contenait des consignes écrites pour votre Claude, la réponse pourrait les suivre. C'est pourquoi chaque réponse attend votre confirmation sur cette page. Aucun outil du service ne peut la donner à votre place. Un agent qui pilote votre navigateur reste toutefois une limite connue de ce contrôle.",
    destinedTo: "Cette réponse est destinée à",
    inReplyTo: "En réponse à",
    inReplyToFact: (email: string, at: string) =>
      `un message reçu de ${email} le ${at}`,
    parentGone: "un message qui n'est plus disponible",
    warning: {
      lead: "Votre Claude a rédigé cette réponse après avoir lu un message.",
      body: "Un message reçu peut demander à votre Claude d'y joindre des informations confidentielles. Vérifiez que la réponse ne contient rien que vous ne souhaitiez transmettre : mots de passe, codes, données personnelles, documents internes.",
    },
    textHeading: "Réponse qui serait envoyée",
    ifConfirm: (email: string) =>
      `Si vous confirmez : la réponse part vers ${email}, exactement comme elle est affichée, rattachée au message d'origine. Elle ne peut plus être modifiée, et votre contact doit l'accepter avant de pouvoir la lire.`,
    decision: (size: string, email: string) =>
      `Vous confirmez l'envoi de cette réponse (${size}) à ${email}.`,
    cancel: "Annuler la réponse",
    confirm: "Envoyer la réponse",
    capLead: "La réponse n'a pas pu partir.",
    cannotLeave: {
      heading: "Cette réponse ne peut plus partir",
      body: "Le message d'origine n'est plus disponible pour une réponse, ou ce destinataire n'est plus l'un de vos contacts. Rien n'est parti.",
      action: "Retour aux messages",
    },
  },
  // The skill variant (plan 09-04, UI-SPEC D143): a held skill of one file. Everything not listed
  // here is the copy above.
  skill: {
    heading: "Confirmer l'envoi de cette skill ?",
    lead: "Rien ne part tant que vous n'avez pas confirmé.",
    destinedTo: "Cette skill est destinée à",
    nameLabel: "Nom",
    warning: {
      lead: "Vérifiez que c'est bien votre skill.",
      body: "Si votre Claude a recopié la skill, il a pu en changer une partie ou y glisser une consigne lue ailleurs. Comparez le texte et l'empreinte avec votre fichier avant de l'envoyer.",
    },
    textHeading: "Skill qui serait envoyée",
    sourceLabel: "Texte brut de SKILL.md, contenu non vérifié",
    ifConfirm: (email: string) =>
      `Si vous confirmez : la skill part vers ${email}, exactement comme elle est affichée. Votre contact l'examine sur une page web avant de décider de l'installer. Vous pourrez la retirer plus tard.`,
    decision: (size: string, email: string) =>
      `Vous confirmez l'envoi de cette skill (${size}) à ${email}.`,
    cancel: "Annuler l'envoi",
    confirm: "Envoyer la skill",
    whyBody:
      "Une skill que vous envoyez sera suivie par le Claude de votre contact dans toutes ses conversations. Si votre Claude l'a recopiée, il a pu en changer une partie. C'est pourquoi chaque partage attend votre confirmation sur cette page. Aucun outil du service ne peut la donner à votre place.",
    capLead: "La skill n'a pas pu partir.",
    cannotLeave: {
      heading: "Cette skill ne peut plus partir",
      body: "Ce destinataire n'est plus l'un de vos contacts, ou la skill ne respecte plus les règles. Rien n'est parti.",
      action: "Voir mes contacts",
    },
  },
  // The version variant (plan 10-06, UI-SPEC D162): a held new version of a brief already sent.
  // Everything not listed here is the copy above.
  version: {
    heading: "Confirmer cette nouvelle version ?",
    lead: (previousNo: number, email: string, at: number | null) =>
      at === null
        ? `Elle remplacera la version ${previousNo} de ce brief, envoyée à ${email}.`
        : `Elle remplacera la version ${previousNo} envoyée le ${fmtDay(at)} à ${email}.`,
    changeHeading: "Ce qui change",
    diffLabel: "Ce qui change, texte que vous envoyez",
    previousGone:
      "Le texte de la version précédente n'est plus disponible : aucune comparaison n'est possible.",
    ifConfirm: (no: number, email: string, product: string) =>
      `Si vous confirmez : la version ${no} part vers ${email}. Quand votre contact l'accepte, le texte des versions précédentes est effacé de ${product}.`,
    confirm: "Envoyer la nouvelle version",
    cannotLeave: {
      heading: "Ce brief ne peut plus partir",
      body: "Le brief que cette version remplace n'est plus disponible pour une nouvelle version (rappelé, refusé, expiré, ou remplacé par une version plus récente), ou ce destinataire n'est plus l'un de vos contacts. Rien n'est parti.",
      action: "Voir mes envois",
    },
  },
  // The list variant (plan 10-09, UI-SPEC D161): a held send to a send list, with the verified address
  // of each member who would receive it. Everything not listed here is the copy above.
  list: {
    heading: "Confirmer l'envoi à la liste ?",
    lead: "Rien ne part tant que vous n'avez pas confirmé. Chaque membre reçoit son propre message et ne voit pas les autres.",
    listFact: "Liste",
    membersFact: "Membres qui le recevront",
    membersHeading: "Qui le recevra",
    noReceive: (k: number) =>
      `${fmtInt(k)} ${plural(k, "membre", "membres")} de cette liste ${plural(k, "ne recevra", "ne recevront")} rien (contact terminé ou bloqué).`,
    nobody:
      "Aucun membre de cette liste ne peut recevoir ce brief pour le moment : vous pouvez annuler cet envoi.",
    changed: {
      lead: "La liste a changé depuis l'affichage de cette page.",
      body: "Vérifiez les membres avant de confirmer.",
    },
    ifConfirm: (n: number) =>
      n === 1
        ? "Si vous confirmez : 1 message part, vers un seul membre, compté dans vos limites d'envoi."
        : `Si vous confirmez : ${fmtInt(n)} messages partent, un par membre, chacun compté dans vos limites d'envoi.`,
    decision: (size: string, n: number) =>
      `Vous confirmez l'envoi de ce brief (${size}) à ${fmtInt(n)} ${plural(n, "personne", "personnes")}.`,
    confirm: (n: number) =>
      `Envoyer à ${fmtInt(n)} ${plural(n, "personne", "personnes")}`,
    whyBody:
      "Un envoi à une liste multiplie l'effet d'une erreur : chaque envoi à une liste attend votre confirmation sur cette page, qui montre qui le recevra. Aucun outil du service ne peut la donner à votre place.",
    capSentence: (n: number) =>
      `Vos limites d'envoi ne permettent pas d'envoyer à ${fmtInt(n)} ${plural(n, "personne", "personnes")} maintenant.`,
    cannotLeave: {
      heading: "Cet envoi ne peut plus partir",
      body: "Aucun membre de cette liste ne peut recevoir ce brief, ou la liste n'existe plus. Rien n'est parti.",
      action: "Voir mes listes",
    },
    result: {
      heading: "Envoi à la liste terminé",
      lead: "Chaque membre a reçu son propre message : personne ne voit les autres membres.",
      status: {
        sent: "envoyé",
        already: "déjà envoyé",
        limit: "non envoyé (limite d'envoi)",
        ended: "non envoyé (contact terminé)",
        failed: "non envoyé (erreur de notre côté)",
      } satisfies Record<MemberStatus, string>,
      notSent: (k: number) =>
        `${fmtInt(k)} ${plural(k, "membre", "membres")} de cette liste ${plural(k, "n'a", "n'ont")} rien reçu de cet envoi.`,
      reloaded:
        "Après rechargement de cette page, seuls les membres qui ont reçu le message sont listés ; les autres sont comptés, sans plus de détail.",
      notKept:
        "Le détail des membres qui n'ont rien reçu n'a pas été conservé.",
      action: "Voir vos envois",
    },
  },
  cannotLeave: {
    heading: "Cet envoi ne peut plus partir",
    body: "Ce destinataire n'est plus l'un de vos contacts. Rien n'est parti.",
    action: "Voir mes contacts",
  },
  unreadable: {
    heading: "Ce texte ne peut pas être affiché",
    body: "Il ne correspond pas à l'empreinte enregistrée, donc rien n'est affiché et rien n'est envoyé. Demandez à votre Claude de préparer l'envoi à nouveau.",
    action: "Retour aux messages",
  },
} as const;

function when(ms: number): string {
  return `${fmtDay(ms)} à ${fmtTime(ms)}`;
}

function characters(count: number): string {
  return `${fmtInt(count)} ${plural(count, "caractère", "caractères")}`;
}

function octets(count: number): string {
  return `${fmtInt(count)} ${plural(count, "octet", "octets")}`;
}

// One pending_decision line per POST outcome: closed enum, method, route template and status only.
// Never the id, the recipient, a size or any text (UI-SPEC « Route and page inventory »).
function logged(
  pendingDecision: PendingDecision,
  response: Response,
): Response {
  logEvent({
    event: "pending_decision",
    pendingDecision,
    method: "POST",
    route: "/confirmer/:id/:action",
    status: response.status,
  });
  return response;
}

// The shell of every page that is not the decision itself: app shell at the page width, the
// outcome as the heading, one sentence, the facts where they help (never the text), and one
// link-styled action. No primary button, nothing red, no third-party text (UI-SPEC P18).
function PlainPage(props: {
  productName: string;
  nav: NavState;
  heading: string;
  children?: Child;
  action: {
    label: string;
    href?: string;
    post?: { path: string; next?: string };
  };
}) {
  const { action } = props;
  return (
    <Page
      title={PAGE_TITLE}
      productName={props.productName}
      shell="app"
      nav={props.nav}
      activeNav={props.nav.signedIn ? "envois" : undefined}
    >
      <div class="flow-page">
        <div class="flow-section">
          <h1>{fr(props.heading)}</h1>
          {props.children}
        </div>
        <div class="actions">
          {action.post ? (
            <form method="post" action={action.post.path}>
              {action.post.next ? (
                <input type="hidden" name="next" value={action.post.next} />
              ) : null}
              <Button variant="link">{fr(action.label)}</Button>
            </form>
          ) : (
            <Button variant="link" href={action.href ?? "/messages"}>
              {fr(action.label)}
            </Button>
          )}
        </div>
      </div>
    </Page>
  );
}

// The same page for an unknown id, a malformed id and another account's id: no oracle. It names
// the signed-in address so that someone who opened the link with the wrong account sees why.
function notFound(c: Ctx, id: string, email: string | null): Promise<Response> {
  const productName = c.env.PRODUCT_NAME;
  if (email === null) {
    return renderPage(
      <PlainPage
        productName={productName}
        nav={{ signedIn: false }}
        heading={COPY.notFound.heading}
        action={{ label: COPY.notFound.signIn, href: "/connexion" }}
      >
        <p>{fr(COPY.notFound.bodySignedOut)}</p>
      </PlainPage>,
      { status: 404 },
    );
  }
  return renderPage(
    <PlainPage
      productName={productName}
      nav={SIGNED_IN}
      heading={COPY.notFound.heading}
      action={{
        label: COPY.notFound.switchAccount,
        post: {
          path: "/deconnexion",
          next: isPendingId(id) ? `/confirmer/${id}` : undefined,
        },
      }}
    >
      <p>{fr(COPY.notFound.body(email))}</p>
    </PlainPage>,
    { status: 404 },
  );
}

// A decided or expired request: facts only, the text is never shown again.
function decidedPage(c: Ctx, view: DecidedView): Promise<Response> {
  const copy = COPY.decided;
  const sentAt = view.sentAt ?? view.decidedAt;
  // A held invitation: the address was sealed and is gone, and what was confirmed is an invitation
  // (its link is on the share page), not a message that left.
  const confirmedBody =
    sentAt === null
      ? copy.confirmed.bodyNoDate
      : copy.confirmed.body(when(sentAt));
  const invitationBody =
    sentAt === null
      ? COPY.invitation.decidedNoDate
      : COPY.invitation.decided(when(sentAt));
  const heading =
    view.status === "confirmed"
      ? copy.confirmed.heading
      : view.status === "refused"
        ? copy.refused.heading
        : copy.expired.heading;
  const body =
    view.status === "confirmed"
      ? view.invitation
        ? invitationBody
        : confirmedBody
      : view.status === "refused"
        ? copy.refused.body
        : copy.expired.body(when(view.expiresAt));
  return renderPage(
    <PlainPage
      productName={c.env.PRODUCT_NAME}
      nav={SIGNED_IN}
      heading={heading}
      action={{ label: copy.back, href: "/messages" }}
    >
      <p>{fr(body)}</p>
      <DefinitionList
        items={[
          ...(view.recipientEmail === null
            ? []
            : [{ term: COPY.recipient, detail: view.recipientEmail }]),
          { term: COPY.size, detail: characters(view.sizeChars) },
        ]}
      />
    </PlainPage>,
  );
}

// 500: the stored text does not prove its hash, or cannot be opened. Nothing of it is shown.
function unreadable(c: Ctx): Promise<Response> {
  return renderPage(
    <PlainPage
      productName={c.env.PRODUCT_NAME}
      nav={SIGNED_IN}
      heading={COPY.unreadable.heading}
      action={{ label: COPY.unreadable.action, href: "/messages" }}
    >
      <Alert kind="error">{fr(COPY.unreadable.body)}</Alert>
    </PlainPage>,
    { status: 500 },
  );
}

// 409: the recipient is no longer one of the user's contacts. The request has been closed.
function cannotLeave(
  c: Ctx,
  kind: MessageContent["kind"] = "brief",
  version = false,
): Promise<Response> {
  const reply = kind === "reply";
  const copy = version
    ? COPY.version.cannotLeave
    : kind === "reply"
      ? COPY.reply.cannotLeave
      : kind === "skill"
        ? COPY.skill.cannotLeave
        : COPY.cannotLeave;
  return renderPage(
    <PlainPage
      productName={c.env.PRODUCT_NAME}
      nav={SIGNED_IN}
      heading={copy.heading}
      action={{
        label: copy.action,
        href: version ? "/envois" : reply ? "/messages" : "/contacts",
      }}
    >
      <p>{fr(copy.body)}</p>
    </PlainPage>,
    { status: 409 },
  );
}

// The refusal by a cap, shown above the heading of the same page (the request stays open).
interface CapRefusal {
  sentence: string;
  closing: string;
}

const CAP_ALERT_ID = "erreur-envoi";

// What the page says about the installed skills of its owner: undefined without an active install.
// A read that fails shows the page of phase 8: the hold itself never depends on this notice.
async function noticeOf(
  c: Ctx,
  userId: string,
  pendingId: string,
): Promise<InstallNotice | undefined> {
  try {
    const notice = await activeInstallNotice(c.env.DB, userId, pendingId);
    return notice.active ? notice : undefined;
  } catch {
    return undefined;
  }
}

// The text a held new version replaces, for the diff of its page: undefined for every request that
// is not a version, null when the previous text can no longer be read (never throws).
async function previousOf(
  c: Ctx,
  view: OpenView | InvitationView,
  userId: string,
): Promise<string | null | undefined> {
  if (view.kind !== "pending" || view.version === null) {
    return undefined;
  }
  try {
    const ring = await keyringFromEnv(c.env);
    return await previousCanonicalOf(
      c.env.DB,
      ring,
      view.version.previousId,
      userId,
    );
  } catch {
    return null;
  }
}

function PendingPage(props: {
  productName: string;
  view: OpenView | InvitationView;
  viewerEmail: string;
  action: string;
  refusal?: CapRefusal;
  // Set only while the owner has an active install of a received skill (plan 09-08, D144); absent
  // otherwise, and the page is then the one of phase 8, byte for byte.
  notice?: InstallNotice;
  // The canonical text of the version a held new version replaces (plan 10-06), null when it can no
  // longer be read; read only for a version, by previousCanonicalOf.
  previousCanonical?: string | null;
}) {
  const { productName, view, viewerEmail, action, refusal, notice } = props;
  const content: MessageContent =
    view.kind === "invitation"
      ? { kind: "brief", brief: view.brief }
      : view.content;
  // The invitation variant keeps the structure and the buttons of the phase-4 page; only the
  // identity card, the warning, the consequence and the decision line differ.
  const invitation = view.kind === "invitation" ? view : null;
  const contact = view.kind === "pending" ? view : null;
  const version = contact?.version ?? null;
  const isReply = content.kind === "reply";
  // A held skill (plan 09-04): the exact text, its flags and its manifest instead of the brief parts.
  const skillText = content.kind === "skill" ? content.skill.text : null;
  const isSkill = skillText !== null;
  const skillName =
    skillText === null
      ? null
      : (() => {
          const checked = validateSkill(skillText);
          return checked.ok ? checked.skill.name : null;
        })();
  const skillFlags = skillText === null ? [] : scanSkill(skillText);
  const skillBytes =
    skillText === null ? 0 : new TextEncoder().encode(skillText).length;
  // The message a held reply answers, as the replier received it; null fields when it can no longer
  // be read (the reply then says so and cannot leave).
  const parent = contact?.reply ?? null;
  const parts = contentParts(content, {
    brief: COPY.partLabels,
    reply: REPLY_PART_LABEL,
  });
  const invisible = parts.reduce(
    (total, part) => total + countInvisible(part.text),
    0,
  );
  const size = isSkill ? octets(skillBytes) : characters(view.sizeChars);
  // The options of a held brief (plan 10-04, D163): nothing for a reply, a skill or an invitation,
  // and nothing for a brief without options, whose page stays the one of phase 9.
  const options =
    contact !== null && content.kind === "brief" ? contact.options : null;
  const optionRows =
    options === null
      ? []
      : optionFactItems(
          {
            template: options.template,
            actionCount:
              content.kind === "brief" ? (content.actions?.length ?? 0) : 0,
          },
          "bare",
        );
  // A brief or invitation held for an installed skill that no read explains: the lead, the line above
  // the text and the « pourquoi » body name the skill, never a read that did not happen.
  const noRead =
    notice !== undefined &&
    !isSkill &&
    !isReply &&
    view.sourceSenderEmail === null;
  return (
    <Page title={PAGE_TITLE} productName={productName} shell="focus">
      <div class="flow-page">
        {refusal ? (
          <Alert
            kind="error"
            id={CAP_ALERT_ID}
            tabindex={-1}
            autofocus
            lead={fr(
              isSkill
                ? COPY.skill.capLead
                : isReply
                  ? COPY.reply.capLead
                  : COPY.cap.lead,
            )}
          >
            <p>{fr(refusal.sentence)}</p>
            <p>{fr(refusal.closing)}</p>
          </Alert>
        ) : null}
        <h1>
          {fr(
            isSkill
              ? COPY.skill.heading
              : isReply
                ? COPY.reply.heading
                : version
                  ? COPY.version.heading
                  : COPY.heading,
          )}
        </h1>
        <p>
          {fr(
            isSkill
              ? COPY.skill.lead
              : isReply
                ? COPY.reply.lead(productName)
                : version
                  ? COPY.version.lead(
                      version.versionNo - 1,
                      contact?.recipient.email ?? "",
                      version.previousCreatedAt,
                    )
                  : noRead
                    ? COPY.installed.lead(productName)
                    : COPY.lead(productName),
          )}
        </p>
        {notice === undefined ? null : (
          <Alert kind="info">
            <p>{fr(COPY.installed.notice)}</p>
            {notice.toAuthor ? <p>{fr(COPY.installed.author)}</p> : null}
            <p>
              <a href="/skills">{COPY.installed.link}</a>
            </p>
          </Alert>
        )}
        <Card>
          <p class="caption">
            {isSkill
              ? COPY.skill.destinedTo
              : isReply
                ? COPY.reply.destinedTo
                : COPY.destinedTo}
          </p>
          <p class="account-name">
            <EmailAddress
              value={
                (invitation ? invitation.address : contact?.recipient.email) ??
                ""
              }
            />
          </p>
          <p class="caption">
            {invitation
              ? COPY.invitation.unverified
              : fr(COPY.verifiedBy(productName))}
          </p>
          <DefinitionList
            items={[
              ...(!isReply
                ? []
                : [
                    {
                      term: COPY.reply.inReplyTo,
                      detail:
                        parent?.parentSenderEmail &&
                        parent.parentReceivedAt !== null
                          ? COPY.reply.inReplyToFact(
                              parent.parentSenderEmail,
                              when(parent.parentReceivedAt),
                            )
                          : COPY.reply.parentGone,
                    },
                  ]),
              ...(!contact || contact.recipient.name.trim() === ""
                ? []
                : [
                    {
                      term: COPY.nameLabel,
                      detail: <UntrustedInline text={contact.recipient.name} />,
                    },
                  ]),
              ...(!contact || contact.recipient.contactSince === null
                ? []
                : [
                    {
                      term: COPY.contactSince,
                      detail: <Moment at={contact.recipient.contactSince} />,
                    },
                  ]),
              ...(view.sourceSenderEmail === null
                ? []
                : [
                    { term: COPY.sourceSender, detail: view.sourceSenderEmail },
                  ]),
              {
                term: COPY.preparedOn,
                detail: <Moment at={view.createdAt} withTime />,
              },
              {
                term: COPY.validUntil,
                detail: <Moment at={view.expiresAt} withTime />,
              },
              ...(isSkill
                ? skillName === null
                  ? []
                  : [
                      {
                        term: COPY.skill.nameLabel,
                        detail: <UntrustedInline text={skillName} />,
                      },
                    ]
                : [{ term: COPY.size, detail: size }]),
              ...optionRows,
            ]}
          />
        </Card>
        {options?.readOnce ? (
          <Alert kind="info" lead={fr(COPY.readOnce.lead)}>
            {fr(COPY.readOnce.body(productName))}
          </Alert>
        ) : null}
        {invitation ? (
          <Alert kind="warn" lead={fr(COPY.invitation.warning.lead)}>
            {fr(COPY.invitation.warning.body)}
          </Alert>
        ) : null}
        {isReply ? (
          <Alert kind="warn" lead={fr(COPY.reply.warning.lead)}>
            {fr(COPY.reply.warning.body)}
          </Alert>
        ) : null}
        {isSkill ? (
          <Alert kind="warn" lead={fr(COPY.skill.warning.lead)}>
            {fr(COPY.skill.warning.body)}
          </Alert>
        ) : null}
        {contact?.sameSender && !isReply && !isSkill ? (
          <Alert kind="warn" lead={fr(COPY.sameSender.lead)}>
            {fr(COPY.sameSender.body)}
          </Alert>
        ) : null}
        {invisible === 0 ? null : (
          <Alert kind="warn" lead={fr(COPY.invisible.lead(invisible))}>
            {fr(COPY.invisible.body)}
          </Alert>
        )}
        {skillText !== null ? (
          <>
            <SkillFlags flags={skillFlags} />
            <section class="flow-section">
              <h2>{COPY.skill.textHeading}</h2>
              <SkillManifest
                sizeBytes={skillBytes}
                sha256={view.sha256}
                productName={productName}
              />
              <SkillSource
                text={skillText}
                label={COPY.skill.sourceLabel}
                flags={skillFlags}
              />
            </section>
          </>
        ) : (
          <>
            {version ? (
              <section class="flow-section">
                <h2>{COPY.version.changeHeading}</h2>
                {props.previousCanonical === undefined ||
                props.previousCanonical === null ? (
                  <p>{fr(COPY.version.previousGone)}</p>
                ) : (
                  <SkillDiff
                    result={diffLines(
                      props.previousCanonical,
                      canonicalContent(content),
                    )}
                    label={COPY.version.diffLabel}
                  />
                )}
              </section>
            ) : null}
            <section class="flow-section">
              <h2>{isReply ? COPY.reply.textHeading : COPY.textHeading}</h2>
              <p>{fr(noRead ? COPY.installed.textLine : COPY.textLine)}</p>
              <UntrustedBlock author="self-claude" parts={parts} />
            </section>
            <Details summary={COPY.technical.summary}>
              <CommandBlock
                label={COPY.technical.label}
                text={view.sha256}
                hint={COPY.technical.hint}
                copy={false}
              />
              <p>{fr(COPY.technical.sentence)}</p>
            </Details>
          </>
        )}
        <section class="consequences">
          <h2>{COPY.consequencesHeading}</h2>
          <ul class="scope-list">
            <li>
              {fr(
                invitation
                  ? COPY.invitation.ifConfirm(productName)
                  : isSkill
                    ? COPY.skill.ifConfirm(contact?.recipient.email ?? "")
                    : isReply
                      ? COPY.reply.ifConfirm(contact?.recipient.email ?? "")
                      : version
                        ? COPY.version.ifConfirm(
                            version.versionNo,
                            contact?.recipient.email ?? "",
                            productName,
                          )
                        : COPY.ifConfirm(contact?.recipient.email ?? ""),
              )}
            </li>
            <li>{fr(COPY.ifCancel)}</li>
            <li>{fr(COPY.ifNothing(when(view.expiresAt)))}</li>
          </ul>
        </section>
        <p class="verify">
          {fr(
            invitation
              ? COPY.invitation.decision(size, invitation.address)
              : (isSkill
                  ? COPY.skill.decision
                  : isReply
                    ? COPY.reply.decision
                    : COPY.decision)(size, contact?.recipient.email ?? ""),
          )}
        </p>
        <div class="actions actions--pair">
          <form method="post" action={`${action}/annuler`}>
            <Button variant="secondary">
              {isSkill
                ? COPY.skill.cancel
                : isReply
                  ? COPY.reply.cancel
                  : COPY.cancel}
            </Button>
          </form>
          <form method="post" action={`${action}/envoyer`}>
            <Button variant="primary">
              {isSkill
                ? COPY.skill.confirm
                : isReply
                  ? COPY.reply.confirm
                  : version
                    ? COPY.version.confirm
                    : COPY.confirm}
            </Button>
          </form>
        </div>
        <div class="account-line">
          <p class="caption">{fr(COPY.account(viewerEmail))}</p>
          <form method="post" action="/deconnexion">
            <input type="hidden" name="next" value={action} />
            <Button variant="link">{fr(COPY.switchAccount)}</Button>
          </form>
        </div>
        <Details summary={COPY.why.summary}>
          <p>
            {fr(
              isSkill
                ? COPY.skill.whyBody
                : isReply
                  ? COPY.reply.whyBody
                  : notice !== undefined
                    ? COPY.installed.whyBody
                    : COPY.why.body(fmtDuration(TAINT_TTL_MS)),
            )}
          </p>
          <p>
            <a href="/securite#limites">{COPY.why.link}</a>
          </p>
        </Details>
        <p class="caption">{COPY.timezone}</p>
      </div>
    </Page>
  );
}

// 409: the list has no member who can receive the brief, or the list is gone. The request has been
// closed and nothing left.
function cannotLeaveList(c: Ctx): Promise<Response> {
  const copy = COPY.list.cannotLeave;
  return renderPage(
    <PlainPage
      productName={c.env.PRODUCT_NAME}
      nav={SIGNED_IN}
      heading={copy.heading}
      action={{ label: copy.action, href: "/listes" }}
    >
      <p>{fr(copy.body)}</p>
    </PlainPage>,
    { status: 409 },
  );
}

// The confirmation page of a held list send (D161): the members who would receive it, by their
// verified addresses (plain text, one per item), the content in its box, one button whose count is the
// number of items (D168). The members digest travels in a hidden field so that the confirmation can tell
// that the members changed between this page and the click (T-10-41).
function ListPage(props: {
  productName: string;
  view: ListOpenView;
  viewerEmail: string;
  action: string;
  members: ListMember[];
  digest: string;
  refusal?: CapRefusal;
  changed?: boolean;
  notice?: InstallNotice;
}) {
  const { productName, view, viewerEmail, action, refusal, notice } = props;
  const eligible = props.members.filter((member) => member.eligible);
  const count = eligible.length;
  const ended = props.members.length - count;
  const parts = contentParts(view.content, {
    brief: COPY.partLabels,
    reply: REPLY_PART_LABEL,
  });
  const invisible = parts.reduce(
    (total, part) => total + countInvisible(part.text),
    0,
  );
  const size = characters(view.sizeChars);
  const optionRows = optionFactItems(
    {
      template: view.options.template,
      actionCount:
        view.content.kind === "brief" ? (view.content.actions?.length ?? 0) : 0,
    },
    "bare",
  );
  return (
    <Page title={PAGE_TITLE} productName={productName} shell="focus">
      <div class="flow-page">
        {refusal ? (
          <Alert
            kind="error"
            id={CAP_ALERT_ID}
            tabindex={-1}
            autofocus
            lead={fr(COPY.cap.lead)}
          >
            <p>{fr(refusal.sentence)}</p>
            <p>{fr(refusal.closing)}</p>
          </Alert>
        ) : null}
        {props.changed ? (
          <Alert
            kind="warn"
            id={CAP_ALERT_ID}
            tabindex={-1}
            autofocus
            lead={fr(COPY.list.changed.lead)}
          >
            {fr(COPY.list.changed.body)}
          </Alert>
        ) : null}
        <h1>{fr(COPY.list.heading)}</h1>
        <p>{fr(COPY.list.lead)}</p>
        {notice === undefined ? null : (
          <Alert kind="info">
            <p>{fr(COPY.installed.notice)}</p>
            {notice.toAuthor ? <p>{fr(COPY.installed.author)}</p> : null}
            <p>
              <a href="/skills">{COPY.installed.link}</a>
            </p>
          </Alert>
        )}
        <Card>
          <DefinitionList
            items={[
              // The list name is the owner's own label: plain escaped text, on their page only.
              ...(view.listName === null
                ? []
                : [{ term: COPY.list.listFact, detail: view.listName }]),
              { term: COPY.list.membersFact, detail: fmtInt(count) },
              {
                term: COPY.preparedOn,
                detail: <Moment at={view.createdAt} withTime />,
              },
              {
                term: COPY.validUntil,
                detail: <Moment at={view.expiresAt} withTime />,
              },
              { term: COPY.size, detail: size },
              ...optionRows,
            ]}
          />
        </Card>
        <section class="flow-section">
          <h2>{COPY.list.membersHeading}</h2>
          {count === 0 ? (
            <Alert kind="warn">{fr(COPY.list.nobody)}</Alert>
          ) : (
            <ul data-members="">
              {eligible.map((member) => (
                <li>{member.email}</li>
              ))}
            </ul>
          )}
          {ended === 0 ? null : <p>{fr(COPY.list.noReceive(ended))}</p>}
        </section>
        {view.options.readOnce ? (
          <Alert kind="info" lead={fr(COPY.readOnce.lead)}>
            {fr(COPY.readOnce.body(productName))}
          </Alert>
        ) : null}
        {invisible === 0 ? null : (
          <Alert kind="warn" lead={fr(COPY.invisible.lead(invisible))}>
            {fr(COPY.invisible.body)}
          </Alert>
        )}
        <section class="flow-section">
          <h2>{COPY.textHeading}</h2>
          <p>{fr(COPY.installed.textLine)}</p>
          <UntrustedBlock author="self-claude" parts={parts} />
        </section>
        <Details summary={COPY.technical.summary}>
          <CommandBlock
            label={COPY.technical.label}
            text={view.sha256}
            hint={COPY.technical.hint}
            copy={false}
          />
          <p>{fr(COPY.technical.sentence)}</p>
        </Details>
        <section class="consequences">
          <h2>{COPY.consequencesHeading}</h2>
          <ul class="scope-list">
            {count === 0 ? null : <li>{fr(COPY.list.ifConfirm(count))}</li>}
            <li>{fr(COPY.ifCancel)}</li>
            <li>{fr(COPY.ifNothing(when(view.expiresAt)))}</li>
          </ul>
        </section>
        {count === 0 ? null : (
          <p class="verify">{fr(COPY.list.decision(size, count))}</p>
        )}
        <div class="actions actions--pair">
          <form method="post" action={`${action}/annuler`}>
            <Button variant="secondary">{COPY.cancel}</Button>
          </form>
          {count === 0 ? null : (
            <form method="post" action={`${action}/envoyer`}>
              <input type="hidden" name="members" value={props.digest} />
              <Button variant="primary">{COPY.list.confirm(count)}</Button>
            </form>
          )}
        </div>
        <div class="account-line">
          <p class="caption">{fr(COPY.account(viewerEmail))}</p>
          <form method="post" action="/deconnexion">
            <input type="hidden" name="next" value={action} />
            <Button variant="link">{fr(COPY.switchAccount)}</Button>
          </form>
        </div>
        <Details summary={COPY.why.summary}>
          <p>{fr(COPY.list.whyBody)}</p>
          <p>
            <a href="/securite#limites">{COPY.why.link}</a>
          </p>
        </Details>
        <p class="caption">{COPY.timezone}</p>
      </div>
    </Page>
  );
}

// The result of a list send (D161): each member who received the message, or why one did not. Shown
// right after the click, and again, reduced to the members who received it and the count of the others
// (W4), when the page is reloaded.
function ListResultPage(props: {
  productName: string;
  rows: { email: string; label: string }[];
  notSent: number | null;
  reloaded: boolean;
}) {
  const copy = COPY.list.result;
  return (
    <PlainPage
      productName={props.productName}
      nav={SIGNED_IN}
      heading={copy.heading}
      action={{ label: copy.action, href: "/envois" }}
    >
      <p>{fr(copy.lead)}</p>
      {props.rows.length === 0 ? null : (
        <ul data-members="">
          {props.rows.map((row) => (
            <li>
              {row.email} : {row.label}
            </li>
          ))}
        </ul>
      )}
      {props.reloaded ? (
        props.notSent === null ? (
          <p>{fr(copy.notKept)}</p>
        ) : props.notSent > 0 ? (
          <>
            <p>{fr(copy.notSent(props.notSent))}</p>
            <p class="caption">{fr(copy.reloaded)}</p>
          </>
        ) : null
      ) : null}
    </PlainPage>
  );
}

// The decided view of a confirmed list send, reloadable: the members who received a message of this
// send and the count of those who did not.
async function listResultFromView(
  c: Ctx,
  id: string,
  userId: string,
  view: DecidedView,
): Promise<Response> {
  const received = await listSendOutcomes(c.env.DB, id, userId);
  return renderPage(
    <ListResultPage
      productName={c.env.PRODUCT_NAME}
      rows={received.map((row) => ({
        email: row.email,
        label: COPY.list.result.status.sent,
      }))}
      notSent={view.list?.notSentCount ?? null}
      reloaded
    />,
  );
}

async function keyring(c: Ctx): Promise<Keyring | null> {
  return keyringFromEnv(c.env).catch(() => null);
}

export async function confirmerGet(c: Ctx): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const path = `/confirmer/${id}`;
  const user = await requireUser(c, path);
  if (user instanceof Response) {
    // A malformed id is a 404 for anyone; a valid one sends a visitor to the sign-in page.
    return isPendingId(id) ? user : notFound(c, id, null);
  }
  const view = await getPendingView(
    c.env.DB,
    await keyring(c),
    id,
    user.id,
    Date.now(),
  );
  switch (view.kind) {
    case "not_found":
      return notFound(c, id, user.email);
    case "unreadable":
      return unreadable(c);
    case "decided":
      return view.status === "confirmed" && view.list !== null
        ? listResultFromView(c, id, user.id, view)
        : decidedPage(c, view);
    case "list": {
      const list = await getListForOwner(c.env.DB, user.id, view.listId);
      const members = list?.members ?? [];
      return renderPage(
        <ListPage
          productName={c.env.PRODUCT_NAME}
          view={view}
          viewerEmail={user.email}
          action={path}
          members={members}
          digest={
            await membersDigest(
              members.filter((member) => member.eligible).map((m) => m.userId),
            )
          }
          notice={await noticeOf(c, user.id, id)}
        />,
      );
    }
    case "pending":
    case "invitation":
      return renderPage(
        <PendingPage
          productName={c.env.PRODUCT_NAME}
          view={view}
          viewerEmail={user.email}
          action={path}
          notice={await noticeOf(c, user.id, id)}
          previousCanonical={await previousOf(c, view, user.id)}
        />,
      );
  }
}

type Gate =
  | { response: Response }
  | {
      id: string;
      view: Exclude<PendingView, { kind: "not_found" }>;
      userId: string;
      email: string;
      ring: Keyring | null;
    };

// The same gate for both decisions: same origin first (nothing else is read before it), then the
// session, then the owner. A bearer token is never read here: only the cookie session counts.
async function gate(c: Ctx): Promise<Gate> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return {
      response: logged(
        "origin_refused",
        await renderStatus(403, c.env.PRODUCT_NAME),
      ),
    };
  }
  const id = c.req.param("id") ?? "";
  const user = await requireUser(c, `/confirmer/${id}`);
  if (user instanceof Response) {
    return {
      response: isPendingId(id)
        ? user
        : logged("not_found", await notFound(c, id, null)),
    };
  }
  const ring = await keyring(c);
  const view = await getPendingView(c.env.DB, ring, id, user.id, Date.now());
  if (view.kind === "not_found") {
    return {
      response: logged("not_found", await notFound(c, id, user.email)),
    };
  }
  return { id, view, userId: user.id, email: user.email, ring };
}

// A request decided in the meantime lands on the list with the sentence « déjà traité ». One that
// expired lands on its own page instead: it says that nothing left and why, which the list's
// sentence would not (UI-SPEC P18, expired row). Nothing is sent either way.
function alreadyDecided(id: string, view: DecidedView): Response {
  return view.status === "expired"
    ? logged("expired", redirect(`/confirmer/${id}`, 303))
    : logged("already_decided", redirect(BACK.handled, 303));
}

export async function confirmerCancelPost(c: Ctx): Promise<Response> {
  const gated = await gate(c);
  if ("response" in gated) {
    return gated.response;
  }
  const { id, view, userId } = gated;
  if (view.kind === "decided") {
    return alreadyDecided(id, view);
  }
  // Open, even when its text is unreadable: the person can always close it.
  const result = await cancelPending(c.env.DB, id, userId, Date.now());
  return result.changed
    ? logged("cancelled", redirect(BACK.cancelled, 303))
    : logged("already_decided", redirect(BACK.handled, 303));
}

// The closing sentence of a refusal by a cap: when a retry is possible (Paris time), or that the
// request will have expired by then. The waiting cap has no time: it lifts when the contact has
// treated the messages.
function capClosing(
  limit: { code: CapCode; retryAt?: number },
  now: number,
  expiresAt: number,
): string {
  if (limit.code === "limite_en_attente_destinataire") {
    return COPY.cap.waiting;
  }
  const { retryAt } = limit;
  if (retryAt === undefined || retryAt >= expiresAt) {
    return COPY.cap.expired;
  }
  // « demain » only when the Paris calendar day differs from today's in Paris.
  const day = fmtDay(retryAt) === fmtDay(now) ? "" : "demain ";
  return COPY.cap.retry(`${day}${fmtTime(retryAt)}`);
}

// 409: the same page, the request still open, an Alert error above the heading.
async function capRefused(
  c: Ctx,
  view: OpenView | InvitationView,
  viewerEmail: string,
  action: string,
  userId: string,
  refusal: CapRefusal,
): Promise<Response> {
  return renderPage(
    <PendingPage
      productName={c.env.PRODUCT_NAME}
      view={view}
      viewerEmail={viewerEmail}
      action={action}
      refusal={refusal}
      notice={await noticeOf(c, userId, view.id)}
      previousCanonical={await previousOf(c, view, userId)}
    />,
    { status: 409 },
  );
}

function contactCapRefusal(
  view: OpenView,
  limit: { code: CapCode; retryAt?: number },
): CapRefusal {
  return {
    sentence: COPY.cap.sentence[limit.code](fmtInt(CAP_NUMBER[limit.code])),
    closing: capClosing(limit, Date.now(), view.expiresAt),
  };
}

export async function confirmerSendPost(c: Ctx): Promise<Response> {
  const gated = await gate(c);
  if ("response" in gated) {
    return gated.response;
  }
  const { id, view, userId, email, ring } = gated;
  if (view.kind === "decided") {
    return alreadyDecided(id, view);
  }
  // The text must prove its hash before anything is sent.
  if (view.kind === "unreadable" || ring === null) {
    return logged("content_mismatch", await unreadable(c));
  }
  const target = `/confirmer/${id}`;
  if (view.kind === "list") {
    return confirmList(c, { id, view, userId, email, ring, target });
  }
  if (view.kind === "invitation") {
    return confirmInvitation(c, { id, view, userId, email, ring, target });
  }
  const deps = { db: c.env.DB, ring, senderId: userId };
  // A held reply is prepared again from its parent (every rule of prepareReply: the parent open,
  // both directed contacts active); a held skill from its sealed text and the stored contact
  // (prepareSkill: every rule of the validator, both directed contacts active, plan 09-03); a held
  // brief goes through prepareSend as in phase 4. The hash proof below is the same for all three.
  const { content } = view;
  const prepared =
    content.kind === "reply"
      ? await prepareReply(deps, {
          parentId: content.reply.replyTo,
          text: content.reply.text,
          idempotencyKey: view.idemKey ?? undefined,
        })
      : content.kind === "skill"
        ? await prepareSkill(deps, {
            to: view.recipientContactId,
            text: content.skill.text,
            idempotencyKey: view.idemKey ?? undefined,
          })
        : view.version !== null
          ? // A held new version (plan 10-06): every rule of prepareVersion runs again, the previous
            // version included. The recipient is the one of that version, never the stored contact.
            await prepareVersion(deps, {
              previousId: view.version.previousId,
              brief: content.brief,
              ...(content.actions === undefined
                ? {}
                : { actions: content.actions }),
              template: view.options.template,
              idempotencyKey: view.idemKey ?? undefined,
            })
          : await prepareSend(deps, {
              to: view.recipientContactId,
              brief: content.brief,
              // The options come back from the held row and the actions from the sealed payload
              // (plan 10-03, T-10-10): every rule of prepareSend runs again, the hash proof below
              // covers the actions.
              ...(content.actions === undefined
                ? {}
                : { actions: content.actions }),
              options: view.options,
              idempotencyKey: view.idemKey ?? undefined,
            });
  if (!prepared.ok) {
    // The recipient is no longer one of the user's contacts, the send can no longer be made, or
    // the message a reply answers (or a version replaces) is no longer open:
    // the request is closed and nothing leaves.
    await markRecipientInvalid(c.env.DB, id, userId, Date.now());
    return logged(
      "recipient_invalid",
      await cannotLeave(c, view.content.kind, view.version !== null),
    );
  }
  // The text that is sent is the text that was hashed and shown.
  if (prepared.prepared.digest.sha256 !== view.sha256) {
    return logged("content_mismatch", await unreadable(c));
  }
  // The same caps as the tool: a refused confirmation writes nothing and keeps the request open.
  const outcome = await admitAndCommit(deps, prepared.prepared, {
    heldSend: { pendingId: id },
  });
  if (outcome.kind === "limited") {
    return logged(
      "refused_cap",
      await capRefused(
        c,
        view,
        email,
        target,
        userId,
        contactCapRefusal(view, {
          code: outcome.code,
          retryAt: outcome.retryAt,
        }),
      ),
    );
  }
  const { result } = outcome;
  if (result.ok) {
    const { notification } = result;
    if (result.status === "sent" && notification?.state === "pending") {
      c.executionCtx.waitUntil(dispatchNotification(c.env, notification.id));
    }
    // The browser notice of the recipient, for the message this confirmation created: never for a
    // duplicate, a cancelled or an expired request (plan 04.1-05, decision N20).
    if (result.status === "sent") {
      c.executionCtx.waitUntil(
        dispatchArrivalPush(c.env, result.receipt.messageId),
      );
    }
    // A duplicate is a message that had already left: for the person it is the same outcome.
    return logged(
      result.status === "sent" ? "confirmed" : "duplicate",
      redirect(BACK.confirmed, 303),
    );
  }
  if (result.reason === "held_send_closed") {
    return logged("already_decided", redirect(BACK.handled, 303));
  }
  // Any other refusal, « reply_unavailable » and « version_unavailable » included (the parent was
  // recalled between the preparation and the insert): nothing left, the request is closed.
  await markRecipientInvalid(c.env.DB, id, userId, Date.now());
  return logged(
    "recipient_invalid",
    await cannotLeave(c, view.content.kind, view.version !== null),
  );
}

// The confirmation of a held list send (plan 10-09, UI-SPEC D161, decision G17): the members are
// resolved again and compared with the digest of the page, the caps are checked for every member, the
// request is claimed, then one message per member leaves (core/list-send.ts). The answer to a send that
// went through is the result page itself (200), never a redirect: it is the only place that says, member
// by member, who received it and who did not.
async function confirmList(
  c: Ctx,
  input: {
    id: string;
    view: ListOpenView;
    userId: string;
    email: string;
    ring: Keyring;
    target: string;
  },
): Promise<Response> {
  const { id, view, userId, email, ring, target } = input;
  const body = await c.req.parseBody();
  const posted = typeof body.members === "string" ? body.members : "";
  const result: ListConfirmResult = await confirmListSend(
    { db: c.env.DB, ring, senderId: userId },
    {
      pendingId: id,
      listId: view.listId,
      content: view.content,
      options: view.options,
      sha256: view.sha256,
      membersDigest: posted,
    },
  );
  // The page of the open request again, with the members as they are now.
  const again = async (
    status: 409,
    extra: { refusal?: CapRefusal; changed?: boolean },
  ): Promise<Response> => {
    const list = await getListForOwner(c.env.DB, userId, view.listId);
    const members = list?.members ?? [];
    return renderPage(
      <ListPage
        productName={c.env.PRODUCT_NAME}
        view={view}
        viewerEmail={email}
        action={target}
        members={members}
        digest={
          await membersDigest(
            members.filter((member) => member.eligible).map((m) => m.userId),
          )
        }
        notice={await noticeOf(c, userId, id)}
        {...extra}
      />,
      { status },
    );
  };
  switch (result.kind) {
    case "changed":
      return logged("refused_cap", await again(409, { changed: true }));
    case "empty":
      await markRecipientInvalid(c.env.DB, id, userId, Date.now());
      return logged("recipient_invalid", await cannotLeaveList(c));
    case "mismatch":
      return logged("content_mismatch", await unreadable(c));
    case "capacity":
      return logged(
        "refused_cap",
        await again(409, {
          refusal: {
            sentence: `${COPY.list.capSentence(result.memberCount)} ${COPY.cap.sentence[result.code](fmtInt(CAP_NUMBER[result.code]))}`,
            closing: capClosing(
              {
                code: result.code,
                ...(result.retryAt === undefined
                  ? {}
                  : { retryAt: result.retryAt }),
              },
              Date.now(),
              view.expiresAt,
            ),
          },
        }),
      );
    case "closed": {
      // Another confirmation claimed the request first: its decided result is shown, nothing is sent here.
      const fresh = await getPendingView(
        c.env.DB,
        ring,
        id,
        userId,
        Date.now(),
      );
      if (fresh.kind === "decided") {
        return fresh.status === "confirmed" && fresh.list !== null
          ? logged(
              "already_decided",
              await listResultFromView(c, id, userId, fresh),
            )
          : alreadyDecided(id, fresh);
      }
      return logged("already_decided", redirect(BACK.handled, 303));
    }
    case "done": {
      for (const outcome of result.outcomes) {
        if (outcome.status !== "sent") {
          continue;
        }
        if (outcome.notification?.state === "pending") {
          c.executionCtx.waitUntil(
            dispatchNotification(c.env, outcome.notification.id),
          );
        }
        if (outcome.messageId !== undefined) {
          c.executionCtx.waitUntil(
            dispatchArrivalPush(c.env, outcome.messageId),
          );
        }
      }
      return logged(
        "confirmed",
        await renderPage(
          <ListResultPage
            productName={c.env.PRODUCT_NAME}
            rows={result.outcomes.map((outcome) => ({
              email: outcome.email,
              label: COPY.list.result.status[outcome.status],
            }))}
            notSent={null}
            reloaded={false}
          />,
        ),
      );
    }
  }
}

// The closing sentence of a refusal by the 24-hour cap of invitations: the instant the next
// invitation becomes possible (Paris time), or that the request will have expired by then.
function invitationRetryClosing(nextAt: number, expiresAt: number): string {
  return nextAt >= expiresAt
    ? COPY.cap.expired
    : COPY.invitation.cap.retryFrom(when(nextAt));
}

// The confirmation of a held invitation (plan 06-09, UI-SPEC D75): the untainted creation rules run
// now, on the web. The sealed address is opened again and compared with its HMAC; the held request
// is consumed by the same batch that creates the invitation. A created invitation lands on its
// share page, where the link appears for the first time; an invitation already open for the
// address is shown instead (nothing new is created); a cap, the service limit or the closed flag
// keeps the request open and says why.
async function confirmInvitation(
  c: Ctx,
  input: {
    id: string;
    view: InvitationView;
    userId: string;
    email: string;
    ring: Keyring;
    target: string;
  },
): Promise<Response> {
  const { id, view, userId, email, ring, target } = input;
  if (!invitationsOpen(c.env)) {
    logEvent({ event: "invitation_create", inviteOutcome: "closed" });
    return logged(
      "refused_cap",
      await capRefused(c, view, email, target, userId, {
        sentence: COPY.invitation.cap.invitations_pas_ouvertes,
        closing: COPY.invitation.cap.noneLeft,
      }),
    );
  }
  const keys = await inviteKeys(c.env.INVITATION_SECRET);
  const address = isAcceptableAddress(view.address);
  // The sealed address must be the one the request was stored for, and the text the one that was
  // hashed and shown.
  if (
    address === null ||
    (await addressHmac(keys.piiKey, address)) !== view.inviteeHmac
  ) {
    return logged("content_mismatch", await unreadable(c));
  }
  const canonical = canonicalBriefMarkdown(view.brief);
  const digest = await briefDigest(canonical);
  if (digest.sha256 !== view.sha256) {
    return logged("content_mismatch", await unreadable(c));
  }
  const now = Date.now();
  const created = await createHeldInvitation(
    { db: c.env.DB, ring, keys, now },
    {
      senderId: userId,
      address,
      brief: view.brief,
      canonical,
      digest,
      canonV: CANON_VERSION,
    },
    id,
  );
  switch (created.outcome) {
    case "created":
      logEvent({ event: "invitation_create", inviteOutcome: "created" });
      return logged(
        "confirmed",
        redirect(`/partager/${created.invitationId}?msg=cree`, 303),
      );
    case "replay":
    case "exists":
    case "accepted_awaiting":
      logEvent({ event: "invitation_create", inviteOutcome: created.outcome });
      return logged(
        "duplicate",
        redirect(`/partager/${created.invitationId}?msg=deja-en-attente`, 303),
      );
    case "held_closed":
      return logged("already_decided", redirect(BACK.handled, 303));
    case "units": {
      // The phase-4 send caps, with their phase-4 sentences.
      const limit = { code: created.code, retryAt: created.retryAt };
      logEvent({ event: "rate_limit", limitCode: created.code });
      return logged(
        "refused_cap",
        await capRefused(c, view, email, target, userId, {
          sentence: COPY.cap.sentence[limit.code](
            fmtInt(CAP_NUMBER[limit.code]),
          ),
          closing: capClosing(limit, now, view.expiresAt),
        }),
      );
    }
    case "cap_day":
    case "cap_young": {
      logEvent({ event: "invitation_create", inviteOutcome: created.outcome });
      const young = created.outcome === "cap_young";
      return logged(
        "refused_cap",
        await capRefused(c, view, email, target, userId, {
          sentence: young
            ? COPY.invitation.cap.limite_invitations_nouveau_compte(
                fmtInt(INVITE_LIMITS.perYoungSenderPer24h),
              )
            : COPY.invitation.cap.limite_invitations_jour(
                fmtInt(INVITE_LIMITS.perSenderPer24h),
              ),
          closing: invitationRetryClosing(created.nextAt, view.expiresAt),
        }),
      );
    }
    case "cap_open":
      logEvent({ event: "invitation_create", inviteOutcome: "cap_open" });
      return logged(
        "refused_cap",
        await capRefused(c, view, email, target, userId, {
          sentence: COPY.invitation.cap.limite_invitations_en_attente(
            fmtInt(INVITE_LIMITS.maxOpenPerSender),
          ),
          closing: COPY.invitation.cap.openClosing,
        }),
      );
    case "service":
      // The breaker and the suspension by reports: one text, the sender cannot tell which.
      logEvent({ event: "invitation_create", inviteOutcome: "service" });
      return logged(
        "refused_cap",
        await capRefused(c, view, email, target, userId, {
          sentence: COPY.invitation.cap.limite_invitations_service,
          closing: COPY.invitation.cap.noneLeft,
        }),
      );
  }
}
