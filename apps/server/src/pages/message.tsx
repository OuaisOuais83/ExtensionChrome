// The message page of the recipient (UI-SPEC P15). Recipient only: the sender, a stranger and an
// unknown id are the same 404 page, so the page is no oracle (D12). Before the decision it shows
// metadata only and no text (O2, D13). GET never writes: link scanners and previews fetch it.
// The decision is a same-origin POST, then a redirect back to the page. After the acceptance the
// page shows the canonical Markdown, but only once its SHA-256, recomputed here, equals the one
// of the sender's receipt.

import {
  type DiffResult,
  diffLines,
  scanSkill,
  validateSkill,
} from "@relay/shared";
import type { Context } from "hono";
import { isSameOriginPost, readSession } from "../auth/internal.ts";
import type { AuthorizeBindings } from "../authorize.tsx";
import {
  markProgress,
  progressForRecipient,
  type RecipientProgress,
  setConsent,
} from "../core/action-progress.ts";
import { openInClaudePhrase } from "../core/claude-link.ts";
import {
  decideMessage,
  getRecipientView,
  type MessageMeta,
  type OpenedMessage,
  readAccepted,
} from "../core/messages.ts";
import { fmtDuration, TAINT_TTL_MS } from "../core/policy/egress.ts";
import { consumeReadOnce } from "../core/read-once.ts";
import {
  findPreviousInstall,
  getInstallByMessage,
  installSkill,
} from "../core/skill-install.ts";
import { type ThreadItem, threadFor } from "../core/thread.ts";
import { previousCanonicalForRecipient } from "../core/version.ts";
import { logEvent } from "../log.ts";
import { contentParts, REPLY_PART_LABEL } from "../read/content-parts.ts";
import {
  Alert,
  Button,
  Card,
  CommandBlock,
  CopyField,
  countInvisible,
  DefinitionList,
  Details,
  EmailAddress,
  Icon,
  JumpLinks,
  MetaTail,
  SkillDiff,
  SkillFlags,
  SkillManifest,
  SkillSource,
  UntrustedBlock,
  UntrustedInline,
} from "../ui/components.tsx";
import { OpenInClaude } from "../ui/open-in-claude.tsx";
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
import { optionFactItems, ReadOnceDecisionAlert } from "./option-facts.tsx";

type Ctx = Context<{ Bindings: AuthorizeBindings }>;

const MESSAGE_ID = /^msg_[A-Za-z0-9_-]{22}$/;

// One title for every variant: nothing written by the sender ever reaches <title> (D13).
const PAGE_TITLE = "Message reçu";
const SIGNED_IN: NavState = { signedIn: true };

const COPY = {
  decisionHeading: "Vous avez reçu un message",
  sentBy: "Message envoyé par",
  verifiedBy: (product: string) => `Adresse vérifiée par ${product}`,
  nameLabel: "Nom choisi par l'expéditeur, non vérifié",
  contactSince: "Dans vos contacts depuis le",
  // The sender is no longer an active contact of the reader (UI-SPEC P15-A).
  contactLabel: "Contact",
  contactEnded: "Ne fait plus partie de vos contacts",
  receivedOn: "Reçu le",
  // A reply (plan 08-04, UI-SPEC D123): only the message answered, from verified metadata.
  replyTerm: "En réponse à",
  replyOriginal: "votre envoi du",
  replyView: "Voir votre envoi",
  replyGone: "un message qui n'est plus disponible",
  // The thread section (UI-SPEC D122): a reply sees the thread, a message sees its replies.
  threadOfReply: "Fil de cette réponse",
  threadOfMessage: "Réponses à ce message",
  size: "Taille",
  readableUntil: "Lisible jusqu'au",
  noPreview: "Le texte du message ne s'affiche pas avant votre décision.",
  consequences: "Ce qui se passe ensuite",
  consequenceItems: [
    "Si vous acceptez : le message s'affiche en entier sur cette page. Vous pouvez le lire, le copier et le télécharger.",
    // The window comes from the policy constant, never from a literal duration.
    `Une fois accepté, vous pouvez aussi demander à votre Claude de le lire. Il le reçoit comme un texte écrit par quelqu'un d'autre, et tout envoi qu'il demande ensuite attend votre confirmation, pendant ${fmtDuration(TAINT_TTL_MS)} après chaque lecture.`,
    "Si vous refusez : le message reste fermé et ne pourra plus être accepté.",
    // Disclosed before the decision, last (UI-SPEC D48): the recipient must know what the sender sees.
    "L'expéditeur voit si vous acceptez ou refusez ce message, et quand il est transmis à votre Claude.",
  ],
  verify: "Acceptez seulement si vous attendiez un message de cette adresse.",
  accept: "Accepter ce message",
  refuse: "Refuser ce message",
  readingHeading: "Message reçu",
  from: "De",
  acceptedOn: "Accepté le",
  // Set only when a connected Claude was handed the text: the server cannot know more (D32).
  handedOn: "Transmis à votre Claude le",
  jumpLinks: [
    { href: "#texte", label: "Texte du message" },
    { href: "#copier", label: "Copier ou télécharger" },
    { href: "#verification", label: "Vérifier l'empreinte" },
    { href: "#claude", label: "Le lire dans Claude" },
  ],
  claudeHeading: "Le lire dans Claude",
  claudeBody: (product: string) =>
    `Dites à votre Claude : « ${openInClaudePhrase(product)} » Il reçoit le texte comme écrit par quelqu'un d'autre, sans les images ni les liens, et ses envois suivants attendent votre confirmation.`,
  claudeInstall: "Votre Claude n'est pas encore relié ? Voir l'installation",
  textHeading: "Texte du message",
  textLine:
    "Ce texte est affiché tel qu'il a été reçu. Les liens ne sont pas cliquables et les images ne sont pas chargées.",
  partLabels: {
    title: "Titre",
    objective: "Objectif",
    context: "Contexte",
    decisions: "Décisions",
    constraints: "Contraintes",
    openQuestions: "Questions ouvertes",
  },
  invisibleBody:
    "Certains peuvent changer le sens de lecture du texte. Ils sont signalés par des repères comme [U+202E] dans le texte ci-dessous. Le texte à copier et le fichier téléchargé restent identiques à l'original.",
  copyHeading: "Copier ou télécharger",
  // Under « Copier ou télécharger », before the copy field (UI-SPEC D48, P15-B).
  erasedOn: (product: string, date: string) =>
    `Ce message sera effacé de ${product} le ${date}. Copiez-le ou téléchargez-le si vous souhaitez le garder.`,
  recallable:
    "Tant que vous ne l'avez pas transmis à votre Claude, l'expéditeur peut le rappeler.",
  copyLabel: "Texte complet, au format Markdown",
  copyLabelReply: "Texte complet de la réponse, au format Markdown",
  copyHint:
    "Dans le cadre, sélectionnez tout le texte (Ctrl+A ou Cmd+A), puis copiez-le (Ctrl+C ou Cmd+C). Sur mobile, appuyez longuement dans le cadre.",
  download: "Télécharger le fichier .md",
  verifyHeading: "Vérifier l'empreinte",
  verifyLead:
    "L'empreinte SHA-256 est calculée à partir du texte : si une seule lettre change, elle change aussi.",
  receiptHash: "Empreinte du reçu d'envoi",
  recomputedHash: "Empreinte recalculée à l'affichage",
  hashHint:
    "Touchez l'empreinte ou cliquez dessus pour la sélectionner, puis copiez-la.",
  identical: "Les deux empreintes sont identiques.",
  fileSize: (bytes: string) => `Taille du fichier : ${bytes} octets.`,
  senderNote:
    "L'expéditeur a reçu cette même empreinte dans le reçu de son envoi : vous pouvez la lui demander pour comparer.",
  selfCheck: "Calculer l'empreinte vous-même",
  selfCheckBody:
    "Après avoir téléchargé le fichier, lancez cette commande dans un terminal, puis comparez le résultat avec l'empreinte ci-dessus (sans tenir compte des espaces).",
  macLinux: "Mac et Linux",
  windows: "Windows",
  back: "Retour aux messages",
  refusedHeading: "Message refusé",
  refusedBody:
    "Vous avez refusé ce message. Il reste fermé : il ne peut plus être accepté.",
  refusedOn: "Refusé le",
  flash: {
    accepte: {
      kind: "success",
      text: "Message accepté. Il s'affiche ci-dessous.",
    },
    "deja-traite": {
      kind: "info",
      text: "Ce message avait déjà été traité depuis un autre onglet ou un autre appareil.",
    },
    // The actions of a brief (plan 10-10, D158): shown inside the actions section, where the
    // anchor of the redirect lands.
    "avancement-enregistre": {
      kind: "success",
      text: "Avancement enregistré.",
    },
    "avancement-partage": { kind: "success", text: "Avancement partagé." },
    "avancement-arrete": {
      kind: "info",
      text: "Vous ne partagez plus l'avancement.",
    },
  },
  notFound: {
    heading: "Ce message est introuvable",
    body: (email: string) =>
      `Il n'existe pas, ou il n'est pas destiné au compte ${email}. Si vous avez plusieurs comptes, connectez-vous avec l'adresse qui a reçu l'e-mail.`,
    bodySignedOut:
      "Il n'existe pas, ou il n'est pas destiné à ce compte. Si vous avez plusieurs comptes, connectez-vous avec l'adresse qui a reçu l'e-mail.",
    switchAccount: "Changer de compte",
    signIn: "Se connecter",
  },
  unavailable: {
    heading: "Ce message n'est plus disponible",
    body: "Sa durée de validité est dépassée, ou son expéditeur l'a retiré. Demandez-lui de vous le renvoyer si besoin.",
    action: "Retour aux messages",
  },
  // The two closed variants (UI-SPEC D49, P15-D). The recipient check runs before them, so naming
  // the reason leaks nothing to a stranger.
  recalled: {
    heading: "Ce message a été rappelé",
    body: (product: string, date: string | null) =>
      `${date === null ? "Son expéditeur l'a rappelé." : `Son expéditeur l'a rappelé le ${date}.`} Il ne peut plus être ouvert, ni sur le web ni dans Claude, et son texte a été effacé de ${product}.`,
    closedOn: "Rappelé le",
  },
  expired: {
    heading: "Ce message a expiré",
    body: (product: string, date: string) =>
      `Il n'est plus lisible depuis le ${date}. Il ne peut plus être ouvert, ni sur le web ni dans Claude, et son texte est effacé de ${product}. Demandez à l'expéditeur de vous le renvoyer si besoin.`,
    closedOn: "Expiré le",
  },
  corrupted: {
    heading: "Ce message ne peut pas être affiché",
    body: "Son contenu ne correspond pas à l'empreinte enregistrée, donc rien n'est affiché. Demandez à l'expéditeur de vous le renvoyer.",
    action: "Retour aux messages",
  },
} as const;

// Read once (plan 10-05, UI-SPEC D159). The gate page holds no text; the reading answer of the POST
// is the reading page with the first Alert; the consumed page says when it was read and nothing else.
const READ_ONCE_COPY = {
  heading: "Brief à lecture unique",
  warnLead: "Une seule lecture possible.",
  warnBody: (product: string) =>
    `Dès que vous l'ouvrez ici ou que votre Claude le lit, son texte est effacé de ${product}. Choisissez le moment : un ordinateur, le temps de le lire en entier. Pensez à noter ce dont vous aurez besoin.`,
  read: "Lire maintenant (une seule fois)",
  readNowInfo: (product: string) =>
    `Son texte vient d'être effacé de ${product}. Cette page ne pourra pas être rechargée.`,
  copyHeading: "Copier le texte",
  copyNow: "Copiez-le maintenant si vous souhaitez le garder.",
  consumedHeading: "Brief à lecture unique, déjà lu",
  consumedBody: (day: string, time: string, product: string) =>
    `Lu le ${day} à ${time}. Son texte a été effacé de ${product}.`,
  jumpLinks: [
    { href: "#texte", label: "Texte du message" },
    { href: "#copier", label: "Copier le texte" },
    { href: "#verification", label: "Vérifier l'empreinte" },
  ],
} as const;

// The versions of a brief (plan 10-07, UI-SPEC D155 to D157). Every sentence is written by the
// service; the text of an earlier version is never shown once it was erased.
const VERSION_COPY = {
  // The earlier version whose text an acceptance erased (D156).
  replacedHeading: "Version remplacée",
  replacedBody: (product: string, day: string | null, no: number | null) =>
    `Le texte de cette version a été effacé de ${product}${day === null ? "" : ` le ${day}`}${no === null ? "" : `, quand vous avez accepté la version ${no}`}.`,
  seeVersion: (no: number | null) =>
    no === null ? "Voir la version plus récente" : `Voir la version ${no}`,
  // A new version waiting for the decision (D155).
  heading: "Nouvelle version d'un brief",
  lead: (email: string, no: number, day: string | null) =>
    day === null
      ? `${email} a envoyé la version ${no} d'un brief.`
      : `${email} a envoyé la version ${no} d'un brief que vous avez reçu le ${day}.`,
  changeHeading: "Ce qui change",
  diffLabel: (email: string, previousNo: number | null, no: number) =>
    previousNo === null
      ? `Ce qui change dans la version ${no}, écrit par ${email}, non vérifié`
      : `Ce qui change entre la version ${previousNo} et la version ${no}, écrit par ${email}, non vérifié`,
  previousGone:
    "La version précédente n'est plus disponible : vous lirez le texte complet après acceptation.",
  acceptInfo: (product: string) =>
    `Si vous acceptez cette version, le texte des versions précédentes est effacé de ${product} et votre Claude ne lira plus que celle-ci.`,
  refuse: "Refuser cette version",
  accept: "Accepter cette version",
  // An earlier version that a newer open one replaces (D156).
  newerExists: "Une version plus récente de ce brief existe.",
  // The reading page of an accepted version (D157).
  versionTerm: "Version",
  versionFact: (no: number, day: string | null) =>
    day === null ? `${no}` : `${no} (remplace la version du ${day})`,
  previousErased: (product: string) =>
    `La version précédente a été effacée de ${product} quand vous avez accepté celle-ci.`,
  threadOfVersion: "Fil de ce brief",
} as const;

// The actions of a brief (plan 10-10, UI-SPEC D158). Every sentence is written by the service; the
// text of an action is third-party text and only ever appears through UntrustedInline.
const ACTIONS_COPY = {
  heading: "Actions à suivre",
  lead: "Cochez ce qui est fait. Cette liste n'est visible que par vous, sauf si vous choisissez de partager l'avancement.",
  legend: "Actions",
  save: "Enregistrer",
  consentHeading: (email: string) => `Partager l'avancement avec ${email} ?`,
  notShared: (email: string) =>
    `${email} ne voit rien de ce que vous cochez. Si vous partagez, cette personne verra quelles actions sont faites et la date de la dernière mise à jour. Vous pourrez arrêter à tout moment.`,
  share: "Partager l'avancement",
  shared: (email: string, day: string) =>
    `Avancement partagé avec ${email} depuis le ${day}.`,
  stop: "Ne plus partager",
  jump: "Actions à suivre",
} as const;

const PROGRESS_FLASH: ReadonlySet<string> = new Set([
  "avancement-enregistre",
  "avancement-partage",
  "avancement-arrete",
]);

// The skill variants (plan 09-06, UI-SPEC D138, P74, P84). Third-party text (the name, the
// description, the lines of the file) only ever appears in an untrusted frame; every sentence here is
// written by the service.
const SKILL_COPY = {
  heading: "Examiner cette skill avant de l'installer",
  sentBy: "Skill envoyée par",
  nameLabel: "Nom",
  receivedOn: "Reçue le",
  warn: {
    lead: "Une skill donne des consignes que votre Claude suivra dans toutes vos conversations, sans vous redemander.",
    body: (email: string, product: string) =>
      `Installez-la seulement si vous faites confiance à ${email} et si vous avez lu tout ce qu'elle contient. Elle peut aussi demander à votre Claude d'agir avec vos autres connecteurs (e-mail, documents) : ${product} ne contrôle que ses propres envois.`,
  },
  hold: (product: string) =>
    `Tant qu'une skill reçue est installée, chaque envoi ${product} depuis votre Claude vous sera demandé en confirmation sur le web.`,
  // A new version of a skill the person already installed (plan 09-09, UI-SPEC D140): what changes, and
  // the fact that nothing is applied before their own install.
  version: {
    heading: "Nouvelle version d'une skill installée",
    lead: (email: string, day: string, product: string) =>
      `${email} vous a déjà envoyé une skill de ce nom, installée le ${day}. Rien ne se met à jour tout seul : si vous installez cette version, elle remplace l'ancienne sur ${product}, puis vous l'importez à nouveau dans Claude.`,
    diffLabel: (email: string) =>
      `Différences avec la version installée, écrites par ${email}, non vérifiées`,
  },
  announcedHeading: "Ce que la skill annonce",
  descriptionLabel: "Description",
  textHeading: "Texte de la skill",
  sourceLabel: (email: string) =>
    `Texte brut de SKILL.md, écrit par ${email}, non vérifié`,
  decision: (size: string, email: string) =>
    `Vous décidez pour cette skill (${size}) de ${email}.`,
  helper:
    "L'installation se termine dans Claude : la page suivante donne le fichier et les étapes.",
  refuse: "Refuser cette skill",
  install: "Installer cette skill",
  refused: {
    heading: "Skill refusée",
    body: "Vous avez refusé cette skill. Elle reste fermée : elle ne peut plus être installée.",
  },
  // A delivered skill whose text no longer passes the shared rule (a message delivered under an
  // older, weaker load-time command rule): never shown, never installed, still refusable.
  invalid: {
    heading: "Cette skill ne peut pas être installée",
    body: (product: string) =>
      `Son texte ne respecte pas les règles des skills de ${product} : il contient par exemple une commande que Claude lancerait au chargement de la skill. Rien n'a été installé. Vous pouvez la refuser pour la fermer.`,
    action: "Refuser cette skill",
  },
  installed: {
    heading: "Skill installée",
    body: "Cette skill a été installée depuis cette page. Le fichier et les étapes d'import se trouvent sur la page de la skill installée.",
    link: "Voir la skill installée",
  },
} as const;

type FlashKey = keyof typeof COPY.flash;

function flashOf(c: Ctx): FlashKey | undefined {
  const value = c.req.query("msg");
  return value !== undefined && Object.hasOwn(COPY.flash, value)
    ? (value as FlashKey)
    : undefined;
}

function characters(count: number): string {
  return `${fmtInt(count)} ${plural(count, "caractère", "caractères")}`;
}

function Flash(props: { flash: FlashKey | undefined; only?: FlashKey }) {
  if (props.flash === undefined) {
    return null;
  }
  if (props.only !== undefined && props.flash !== props.only) {
    return null;
  }
  const copy = COPY.flash[props.flash];
  return <Alert kind={copy.kind}>{fr(copy.text)}</Alert>;
}

// An earlier version that a newer open one replaces (D156): one info Alert and the way to the newer
// version. Nothing of either text.
function NewerVersionNotice(props: { meta: MessageMeta }) {
  const { meta } = props;
  return (
    <>
      <Alert kind="info">{fr(VERSION_COPY.newerExists)}</Alert>
      {meta.newerVersionId === null ? null : (
        <div class="actions">
          <Button variant="secondary" href={`/messages/${meta.newerVersionId}`}>
            {VERSION_COPY.seeVersion(meta.newerVersionNo)}
          </Button>
        </div>
      )}
    </>
  );
}

function DecisionPage(props: {
  productName: string;
  meta: MessageMeta;
  action: string;
  // A new version waiting for the decision (plan 10-07, D155): the line diff against the previous
  // text, or null when that text is gone. Absent for every other brief.
  version?: { diff: DiffResult | null };
}) {
  const { productName, meta, action } = props;
  const version = props.version;
  // An earlier version that a newer open one replaces (D156): it can only be refused.
  const newer = meta.newerVersionId !== null;
  return (
    <Page title={PAGE_TITLE} productName={productName} shell="focus">
      <div class="form-page">
        <h1>
          {version === undefined ? COPY.decisionHeading : VERSION_COPY.heading}
        </h1>
        <Card>
          <p class="caption">{COPY.sentBy}</p>
          <p class="account-name">
            <EmailAddress value={meta.senderEmail} />
          </p>
          <p class="caption">{fr(COPY.verifiedBy(productName))}</p>
          <DefinitionList
            items={[
              ...(meta.senderName.trim() === ""
                ? []
                : [
                    {
                      term: COPY.nameLabel,
                      detail: <UntrustedInline text={meta.senderName} />,
                    },
                  ]),
              meta.senderActive && meta.contactSince !== null
                ? {
                    term: COPY.contactSince,
                    detail: <Moment at={meta.contactSince} />,
                  }
                : { term: COPY.contactLabel, detail: COPY.contactEnded },
              {
                term: COPY.receivedOn,
                detail: <Moment at={meta.createdAt} withTime />,
              },
              ...(meta.replyToId === null
                ? []
                : [
                    {
                      term: COPY.replyTerm,
                      detail:
                        meta.parentCreatedAt === null ? (
                          fr(COPY.replyGone)
                        ) : (
                          <>
                            {COPY.replyOriginal}{" "}
                            <Moment at={meta.parentCreatedAt} withTime />
                            <MetaTail>
                              <a href={`/envois/${meta.replyToId}`}>
                                {COPY.replyView}
                              </a>
                            </MetaTail>
                          </>
                        ),
                    },
                  ]),
              { term: COPY.size, detail: characters(meta.sizeChars) },
              ...optionFactItems(
                { template: meta.template, actionCount: meta.actionCount },
                "count",
              ),
              {
                term: COPY.readableUntil,
                detail: <Moment at={meta.expiresAt} />,
              },
            ]}
          />
        </Card>
        {meta.readOnce ? (
          <ReadOnceDecisionAlert
            productName={productName}
            senderEmail={meta.senderEmail}
          />
        ) : null}
        {version === undefined ? (
          <p>{fr(COPY.noPreview)}</p>
        ) : (
          <>
            <p>
              {fr(
                VERSION_COPY.lead(
                  meta.senderEmail,
                  meta.versionNo ?? 2,
                  meta.previousCreatedAt === null
                    ? null
                    : fmtDay(meta.previousCreatedAt),
                ),
              )}
            </p>
            <section class="flow-section">
              <h2>{VERSION_COPY.changeHeading}</h2>
              {version.diff === null ? (
                <p>{fr(VERSION_COPY.previousGone)}</p>
              ) : (
                <SkillDiff
                  result={version.diff}
                  label={VERSION_COPY.diffLabel(
                    meta.senderEmail,
                    meta.previousVersionNo,
                    meta.versionNo ?? 2,
                  )}
                />
              )}
            </section>
            <Alert kind="info">
              {fr(VERSION_COPY.acceptInfo(productName))}
            </Alert>
          </>
        )}
        {newer ? <NewerVersionNotice meta={meta} /> : null}
        <section class="consequences">
          <h2>{COPY.consequences}</h2>
          <ul class="scope-list">
            {COPY.consequenceItems.map((item) => (
              <li>{fr(item)}</li>
            ))}
          </ul>
        </section>
        <p class="verify">{fr(COPY.verify)}</p>
        {version !== undefined ? (
          <div class="actions actions--pair">
            <form method="post" action={`${action}/refuser`}>
              <Button variant="secondary">{VERSION_COPY.refuse}</Button>
            </form>
            <form method="post" action={`${action}/accepter`}>
              <Button variant="primary">{VERSION_COPY.accept}</Button>
            </form>
          </div>
        ) : newer ? (
          <div class="actions">
            <form method="post" action={`${action}/refuser`}>
              <Button variant="secondary">{COPY.refuse}</Button>
            </form>
          </div>
        ) : (
          <div class="actions actions--pair">
            <form method="post" action={`${action}/accepter`}>
              <Button variant="primary">{COPY.accept}</Button>
            </form>
            <form method="post" action={`${action}/refuser`}>
              <Button variant="secondary">{COPY.refuse}</Button>
            </form>
          </div>
        )}
        <OpenInClaude productName={productName} />
      </div>
    </Page>
  );
}

function octets(count: number): string {
  return `${fmtInt(count)} ${plural(count, "octet", "octets")}`;
}

// The decision view of a delivered skill (UI-SPEC D138): everything the person needs before deciding
// sits on this page, the whole raw text included (M3). The page is read-only: the name, the
// description and the lines are escaped text in untrusted frames, never Markdown or HTML.
function SkillPreviewPage(props: {
  productName: string;
  meta: MessageMeta;
  action: string;
  skill: { name: string; description: string; text: string };
  // The version this one replaces when installed: the installed date and the text to diff against.
  previous: { installedAt: number; text: string } | null;
}) {
  const { productName, meta, action, skill, previous } = props;
  const flags = scanSkill(skill.text);
  return (
    <Page title={PAGE_TITLE} productName={productName} shell="focus">
      <div class="flow-page">
        <h1>{SKILL_COPY.heading}</h1>
        <Card>
          <p class="caption">{SKILL_COPY.sentBy}</p>
          <p class="account-name">
            <EmailAddress value={meta.senderEmail} />
          </p>
          <p class="caption">{fr(COPY.verifiedBy(productName))}</p>
          <DefinitionList
            items={[
              meta.senderActive && meta.contactSince !== null
                ? {
                    term: COPY.contactSince,
                    detail: <Moment at={meta.contactSince} />,
                  }
                : { term: COPY.contactLabel, detail: COPY.contactEnded },
              {
                term: SKILL_COPY.nameLabel,
                detail: <UntrustedInline text={skill.name} />,
              },
              {
                term: SKILL_COPY.receivedOn,
                detail: <Moment at={meta.createdAt} withTime />,
              },
            ]}
          />
        </Card>
        <Alert kind="warn" lead={fr(SKILL_COPY.warn.lead)}>
          {fr(SKILL_COPY.warn.body(meta.senderEmail, productName))}
        </Alert>
        <Alert kind="info">{fr(SKILL_COPY.hold(productName))}</Alert>
        {previous === null ? null : (
          <section class="flow-section">
            <h2>{SKILL_COPY.version.heading}</h2>
            <p>
              {fr(
                SKILL_COPY.version.lead(
                  meta.senderEmail,
                  fmtDay(previous.installedAt),
                  productName,
                ),
              )}
            </p>
            <SkillDiff
              result={diffLines(previous.text, skill.text)}
              label={SKILL_COPY.version.diffLabel(meta.senderEmail)}
            />
          </section>
        )}
        <section class="flow-section">
          <h2>{SKILL_COPY.announcedHeading}</h2>
          <UntrustedBlock
            who={meta.senderEmail}
            parts={[
              {
                label: SKILL_COPY.descriptionLabel,
                text: skill.description,
              },
            ]}
          />
        </section>
        <SkillFlags flags={flags} />
        <section class="flow-section">
          <h2>{SKILL_COPY.textHeading}</h2>
          <SkillManifest
            sizeBytes={meta.sizeBytes}
            sha256={meta.contentSha256}
            productName={productName}
            copyId="empreinte-skill"
          />
          <SkillSource
            text={skill.text}
            label={SKILL_COPY.sourceLabel(meta.senderEmail)}
            flags={flags}
          />
        </section>
        <p class="verify">
          {fr(SKILL_COPY.decision(octets(meta.sizeBytes), meta.senderEmail))}
        </p>
        <div class="actions actions--pair">
          <form method="post" action={`${action}/refuser`}>
            <Button variant="secondary">{SKILL_COPY.refuse}</Button>
          </form>
          <form method="post" action={`${action}/installer`}>
            <Button variant="primary">{SKILL_COPY.install}</Button>
          </form>
        </div>
        <p>{fr(SKILL_COPY.helper)}</p>
      </div>
    </Page>
  );
}

// An installed skill on the message page (UI-SPEC P84): one short page that points to the install.
// The source is never shown here: the skill page keeps the copy, and the message is not a second way
// to read it.
function SkillInstalledPage(props: {
  productName: string;
  installId: string;
  flash: FlashKey | undefined;
}) {
  return (
    <Page
      title={PAGE_TITLE}
      productName={props.productName}
      shell="app"
      nav={SIGNED_IN}
      activeNav="messages"
    >
      <div class="form-page">
        <h1>{SKILL_COPY.installed.heading}</h1>
        <Flash flash={props.flash} only="deja-traite" />
        <p>{fr(SKILL_COPY.installed.body)}</p>
        <div class="actions">
          <Button variant="primary" href={`/skills/${props.installId}`}>
            {SKILL_COPY.installed.link}
          </Button>
        </div>
        <Button variant="link" href="/messages">
          {COPY.back}
        </Button>
      </div>
    </Page>
  );
}

// The checklist of the actions of a brief and the consent block (plan 10-10, UI-SPEC D158). Two
// same-origin POSTs, no script: the boxes are native, the label of each is the sender's text in an
// untrusted frame behind its number. The sender sees nothing of this page unless the recipient
// shares the progress (T-10-46).
function ActionsSection(props: {
  meta: MessageMeta;
  actions: readonly string[];
  progress: RecipientProgress;
  flash: FlashKey | undefined;
}) {
  const { meta, actions, progress } = props;
  const done = new Set(progress.done);
  return (
    <section class="flow-section">
      <h2 id="actions">{ACTIONS_COPY.heading}</h2>
      <Flash flash={props.flash} />
      <p>{fr(ACTIONS_COPY.lead)}</p>
      <form method="post" action={`/messages/${meta.id}/actions`}>
        <fieldset class="choices">
          <legend>{ACTIONS_COPY.legend}</legend>
          {actions.map((text, index) => {
            const position = index + 1;
            const name = `action-${position}`;
            return (
              <label class="choice" for={name}>
                <input
                  id={name}
                  type="checkbox"
                  name={name}
                  value="1"
                  checked={done.has(position)}
                />
                <span class="choice-text">{`${position}.`}</span>
                <UntrustedInline text={text} />
              </label>
            );
          })}
        </fieldset>
        <div class="actions">
          <Button variant="secondary">{ACTIONS_COPY.save}</Button>
        </div>
      </form>
      <h3>{fr(ACTIONS_COPY.consentHeading(meta.senderEmail))}</h3>
      {progress.sharedAt === null ? (
        <>
          <p>{fr(ACTIONS_COPY.notShared(meta.senderEmail))}</p>
          <form method="post" action={`/messages/${meta.id}/avancement`}>
            <Button variant="secondary" name="partager" value="1">
              {ACTIONS_COPY.share}
            </Button>
          </form>
        </>
      ) : (
        <>
          <Alert kind="info">
            {fr(
              ACTIONS_COPY.shared(meta.senderEmail, fmtDay(progress.sharedAt)),
            )}
          </Alert>
          <form method="post" action={`/messages/${meta.id}/avancement`}>
            <Button variant="secondary" name="partager" value="0">
              {ACTIONS_COPY.stop}
            </Button>
          </form>
        </>
      )}
    </section>
  );
}

// The withdrawal of a consent on a brief that is closed for its reader (recalled, expired, replaced
// by a newer version they accepted; quick fix 2026-12-03, finding 2). The closures clear the consent
// themselves; this block is for the time before the hourly purge and for a row closed by an earlier
// release: while a consent is stored, its recipient can still withdraw it from the page they reach.
// Nothing of the brief or its actions is shown, only the consent and its form.
function StopSharingSection(props: {
  meta: MessageMeta;
  progress: RecipientProgress | null;
  flash: FlashKey | undefined;
}) {
  const { meta, progress } = props;
  if (progress === null || progress.sharedAt === null) {
    return props.flash === "avancement-arrete" ? (
      <Flash flash={props.flash} only="avancement-arrete" />
    ) : null;
  }
  return (
    <section class="flow-section">
      <h2 id="actions">{ACTIONS_COPY.heading}</h2>
      <Alert kind="info">
        {fr(ACTIONS_COPY.shared(meta.senderEmail, fmtDay(progress.sharedAt)))}
      </Alert>
      <form method="post" action={`/messages/${meta.id}/avancement`}>
        <Button variant="secondary" name="partager" value="0">
          {ACTIONS_COPY.stop}
        </Button>
      </form>
    </section>
  );
}

function ReadingPage(props: {
  productName: string;
  meta: MessageMeta;
  opened: Extract<OpenedMessage, { ok: true }>;
  flash: FlashKey | undefined;
  // The messages of the thread the reader sent or received, oldest first (empty when none).
  thread: readonly ThreadItem[];
  // The answer of the single read of a read-once brief (plan 10-05): the first Alert says the text
  // is already erased, there is no download, no file to check and no « lire dans Claude » section.
  readOnceNow?: boolean;
  // The ticks and the consent of the recipient for a brief with actions (plan 10-10, D158); null
  // for every other message.
  progress?: RecipientProgress | null;
}) {
  const { productName, meta, opened } = props;
  const once = props.readOnceNow === true;
  const actions =
    opened.content.kind === "brief" ? (opened.content.actions ?? []) : [];
  const progress =
    props.progress !== undefined &&
    props.progress !== null &&
    actions.length === props.progress.total
      ? props.progress
      : null;
  const progressFlash =
    props.flash !== undefined && PROGRESS_FLASH.has(props.flash)
      ? props.flash
      : undefined;
  const parts = contentParts(opened.content, {
    brief: COPY.partLabels,
    reply: REPLY_PART_LABEL,
  });
  const invisible = parts.reduce(
    (total, part) => total + countInvisible(part.text),
    0,
  );
  const hasName = meta.senderName.trim() !== "";
  const hashes = `/messages/${meta.id}`;
  return (
    <Page
      title={PAGE_TITLE}
      productName={productName}
      shell="app"
      nav={SIGNED_IN}
      activeNav="messages"
    >
      <div class="flow-page">
        <h1>{COPY.readingHeading}</h1>
        <Flash flash={progressFlash === undefined ? props.flash : undefined} />
        {meta.newerVersionId === null ? null : (
          <NewerVersionNotice meta={meta} />
        )}
        {once ? (
          <Alert kind="info">
            {fr(READ_ONCE_COPY.readNowInfo(productName))}
          </Alert>
        ) : null}
        <DefinitionList
          items={[
            { term: COPY.from, detail: meta.senderEmail },
            ...(hasName
              ? [
                  {
                    term: COPY.nameLabel,
                    detail: <UntrustedInline text={meta.senderName} />,
                  },
                ]
              : []),
            {
              term: COPY.receivedOn,
              detail: <Moment at={meta.createdAt} withTime />,
            },
            ...(meta.acceptedAt === null
              ? []
              : [
                  {
                    term: COPY.acceptedOn,
                    detail: <Moment at={meta.acceptedAt} withTime />,
                  },
                ]),
            ...(meta.readAt === null
              ? []
              : [
                  {
                    term: COPY.handedOn,
                    detail: <Moment at={meta.readAt} withTime />,
                  },
                ]),
            // D157: the version fact, then the template of the brief; the actions are a part of the
            // block below.
            ...(meta.versionNo === null
              ? []
              : [
                  {
                    term: VERSION_COPY.versionTerm,
                    detail: VERSION_COPY.versionFact(
                      meta.versionNo,
                      meta.previousCreatedAt === null
                        ? null
                        : fmtDay(meta.previousCreatedAt),
                    ),
                  },
                ]),
            ...optionFactItems(
              { template: meta.template, actionCount: 0 },
              "count",
            ),
            {
              term: COPY.readableUntil,
              detail: <Moment at={meta.expiresAt} />,
            },
          ]}
        />
        {meta.versionNo === null ? null : (
          <p>{fr(VERSION_COPY.previousErased(productName))}</p>
        )}
        <JumpLinks
          links={
            once
              ? READ_ONCE_COPY.jumpLinks
              : progress === null
                ? COPY.jumpLinks
                : [
                    COPY.jumpLinks[0],
                    { href: "#actions", label: ACTIONS_COPY.jump },
                    ...COPY.jumpLinks.slice(1),
                  ]
          }
        />
        {invisible === 0 ? null : (
          <Alert
            kind="warn"
            lead={fr(
              `Ce message contient ${fmtInt(invisible)} ${plural(invisible, "caractère invisible", "caractères invisibles")}.`,
            )}
          >
            {fr(COPY.invisibleBody)}
          </Alert>
        )}
        <section class="flow-section">
          <h2 id="texte">{COPY.textHeading}</h2>
          <p>{fr(COPY.textLine)}</p>
          <UntrustedBlock
            who={hasName ? meta.senderName : meta.senderEmail}
            parts={parts}
          />
        </section>
        {progress === null ? null : (
          <ActionsSection
            meta={meta}
            actions={actions}
            progress={progress}
            flash={progressFlash}
          />
        )}
        <section class="flow-section">
          <h2 id="copier">
            {once ? READ_ONCE_COPY.copyHeading : COPY.copyHeading}
          </h2>
          <p>
            {fr(
              once
                ? READ_ONCE_COPY.copyNow
                : COPY.erasedOn(productName, fmtDay(meta.expiresAt)),
            )}
          </p>
          {once || meta.readAt !== null || meta.versionNo !== null ? null : (
            <p>{fr(COPY.recallable)}</p>
          )}
          <CopyField
            id="copie"
            label={
              opened.content.kind === "reply"
                ? COPY.copyLabelReply
                : COPY.copyLabel
            }
            value={opened.canonical}
            hint={fr(COPY.copyHint)}
            copy
            copyWhat="le texte complet"
          />
          {once ? null : (
            <div class="actions">
              <Button
                variant="secondary"
                href={`${hashes}/original.md`}
                download
                icon="download"
              >
                {COPY.download}
              </Button>
            </div>
          )}
        </section>
        <section class="flow-section">
          <h2 id="verification">{COPY.verifyHeading}</h2>
          <p>{fr(COPY.verifyLead)}</p>
          <CommandBlock
            label={COPY.receiptHash}
            text={meta.contentSha256}
            hint={COPY.hashHint}
            id="empreinte-recu"
            copy
            copyWhat="l'empreinte du reçu d'envoi"
          />
          <CommandBlock
            label={COPY.recomputedHash}
            text={opened.recomputedSha256}
            hint={COPY.hashHint}
            id="empreinte-recalculee"
            copy
            copyWhat="l'empreinte recalculée"
          />
          <p class="match">
            <Icon name="check-circle" />
            <span>{COPY.identical}</span>
          </p>
          <p>{COPY.fileSize(fmtInt(opened.sizeBytes))}</p>
          <p>{fr(COPY.senderNote)}</p>
          {once ? null : (
            <Details summary={COPY.selfCheck}>
              <p>{fr(COPY.selfCheckBody)}</p>
              <CommandBlock
                label={COPY.macLinux}
                text={`shasum -a 256 brief-${meta.id}.md`}
                id="commande-mac-linux"
                copy
                copyWhat="la commande pour Mac ou Linux"
              />
              <CommandBlock
                label={COPY.windows}
                text={`certutil -hashfile brief-${meta.id}.md SHA256`}
                id="commande-windows"
                copy
                copyWhat="la commande pour Windows"
              />
            </Details>
          )}
        </section>
        <ThreadList
          heading={
            meta.replyToId !== null
              ? COPY.threadOfReply
              : meta.versionNo !== null
                ? VERSION_COPY.threadOfVersion
                : COPY.threadOfMessage
          }
          items={props.thread}
        />
        {once ? null : (
          <section class="flow-section">
            <h2 id="claude">{COPY.claudeHeading}</h2>
            <p>{fr(COPY.claudeBody(productName))}</p>
            <Button variant="link" href="/installer">
              {fr(COPY.claudeInstall)}
            </Button>
          </section>
        )}
        <Button variant="link" href="/messages">
          {COPY.back}
        </Button>
      </div>
    </Page>
  );
}

// The gate of a read-once brief (UI-SPEC D159): the page of an accepted, unread read-once brief holds
// no text and no link to the file. The Alert that states the consequence sits right before the one
// primary button; the read itself is a same-origin POST (a GET, a preview or a prefetch never
// consumes anything, T-10-21).
function ReadOnceGatePage(props: {
  productName: string;
  meta: MessageMeta;
  flash: FlashKey | undefined;
}) {
  const { productName, meta } = props;
  return (
    <Page
      title={PAGE_TITLE}
      productName={productName}
      shell="app"
      nav={SIGNED_IN}
      activeNav="messages"
    >
      <div class="form-page">
        <h1>{READ_ONCE_COPY.heading}</h1>
        <Flash flash={props.flash} only="deja-traite" />
        <DefinitionList
          items={[
            { term: COPY.from, detail: meta.senderEmail },
            {
              term: COPY.receivedOn,
              detail: <Moment at={meta.createdAt} withTime />,
            },
            ...(meta.acceptedAt === null
              ? []
              : [
                  {
                    term: COPY.acceptedOn,
                    detail: <Moment at={meta.acceptedAt} withTime />,
                  },
                ]),
            ...optionFactItems(
              { template: meta.template, actionCount: 0 },
              "count",
            ),
            {
              term: COPY.readableUntil,
              detail: <Moment at={meta.expiresAt} />,
            },
          ]}
        />
        <Alert kind="warn" lead={fr(READ_ONCE_COPY.warnLead)}>
          {fr(READ_ONCE_COPY.warnBody(productName))}
        </Alert>
        <form method="post" action={`/messages/${meta.id}/lire`}>
          <Button variant="primary">{READ_ONCE_COPY.read}</Button>
        </form>
        <Button variant="link" href="/messages">
          {COPY.back}
        </Button>
      </div>
    </Page>
  );
}

// A read-once brief that was read (UI-SPEC D159): when, and that its text is gone. The surface of
// the read is not stored, so the sentence does not name it.
function ConsumedPage(props: { productName: string; meta: MessageMeta }) {
  const { productName, meta } = props;
  const readAt = meta.readAt ?? meta.createdAt;
  return (
    <Page
      title={PAGE_TITLE}
      productName={productName}
      shell="app"
      nav={SIGNED_IN}
      activeNav="messages"
    >
      <div class="form-page">
        <h1>{READ_ONCE_COPY.consumedHeading}</h1>
        <p>
          {fr(
            READ_ONCE_COPY.consumedBody(
              fmtDay(readAt),
              fmtTime(readAt),
              productName,
            ),
          )}
        </p>
        <DefinitionList
          items={[
            { term: COPY.from, detail: meta.senderEmail },
            {
              term: COPY.receivedOn,
              detail: <Moment at={meta.createdAt} withTime />,
            },
          ]}
        />
        <Button variant="link" href="/messages">
          {COPY.back}
        </Button>
      </div>
    </Page>
  );
}

// An earlier version whose text was erased when a newer one was accepted (D156): the day, the number
// of the version that replaced it and a link to it. Nothing of the text, which no longer exists.
function SupersededPage(props: {
  productName: string;
  meta: MessageMeta;
  progress: RecipientProgress | null;
  flash: FlashKey | undefined;
}) {
  const { productName, meta } = props;
  return (
    <Page
      title={VERSION_COPY.replacedHeading}
      productName={productName}
      shell="app"
      nav={SIGNED_IN}
      activeNav="messages"
    >
      <div class="form-page">
        <h1>{VERSION_COPY.replacedHeading}</h1>
        <p>
          {fr(
            VERSION_COPY.replacedBody(
              productName,
              meta.supersededAt === null ? null : fmtDay(meta.supersededAt),
              meta.newerVersionNo,
            ),
          )}
        </p>
        <DefinitionList
          items={[
            { term: COPY.from, detail: meta.senderEmail },
            {
              term: COPY.receivedOn,
              detail: <Moment at={meta.createdAt} withTime />,
            },
          ]}
        />
        {meta.newerVersionId === null ? null : (
          <div class="actions">
            <Button
              variant="secondary"
              href={`/messages/${meta.newerVersionId}`}
            >
              {VERSION_COPY.seeVersion(meta.newerVersionNo)}
            </Button>
          </div>
        )}
        <StopSharingSection
          meta={meta}
          progress={props.progress}
          flash={props.flash}
        />
        <Button variant="link" href="/messages">
          {COPY.back}
        </Button>
      </div>
    </Page>
  );
}

function RefusedPage(props: {
  productName: string;
  meta: MessageMeta;
  flash: FlashKey | undefined;
}) {
  const { productName, meta } = props;
  return (
    <Page
      title={PAGE_TITLE}
      productName={productName}
      shell="app"
      nav={SIGNED_IN}
      activeNav="messages"
    >
      <div class="form-page">
        <h1>
          {meta.isSkill ? SKILL_COPY.refused.heading : COPY.refusedHeading}
        </h1>
        <Flash flash={props.flash} only="deja-traite" />
        <p>{fr(meta.isSkill ? SKILL_COPY.refused.body : COPY.refusedBody)}</p>
        <DefinitionList
          items={[
            { term: COPY.from, detail: meta.senderEmail },
            {
              term: COPY.receivedOn,
              detail: <Moment at={meta.createdAt} withTime />,
            },
            ...(meta.refusedAt === null
              ? []
              : [
                  {
                    term: COPY.refusedOn,
                    detail: <Moment at={meta.refusedAt} withTime />,
                  },
                ]),
          ]}
        />
        <Button variant="link" href="/messages">
          {COPY.back}
        </Button>
      </div>
    </Page>
  );
}

// The recalled and expired variants (UI-SPEC D49, P15-D): the app shell, status 404, the verified
// address, the reception date and the date of the closure. Never a title, a text or a chosen name.
function ClosedPage(props: {
  productName: string;
  meta: MessageMeta;
  variant: "recalled" | "expired";
  progress: RecipientProgress | null;
  flash: FlashKey | undefined;
}) {
  const { productName, meta, variant } = props;
  const copy = COPY[variant];
  const closedAt = variant === "recalled" ? meta.recalledAt : meta.expiredAt;
  const body =
    variant === "recalled"
      ? COPY.recalled.body(
          productName,
          closedAt === null ? null : fmtDay(closedAt),
        )
      : COPY.expired.body(productName, fmtDay(closedAt ?? meta.expiresAt));
  return (
    <Page
      title={fr(copy.heading)}
      productName={productName}
      shell="app"
      nav={SIGNED_IN}
      activeNav="messages"
    >
      <div class="form-page">
        <h1>{fr(copy.heading)}</h1>
        <p>{fr(body)}</p>
        <DefinitionList
          items={[
            { term: COPY.from, detail: meta.senderEmail },
            {
              term: COPY.receivedOn,
              detail: <Moment at={meta.createdAt} withTime />,
            },
            ...(closedAt === null
              ? []
              : [
                  {
                    term: copy.closedOn,
                    detail: <Moment at={closedAt} />,
                  },
                ]),
          ]}
        />
        <StopSharingSection
          meta={meta}
          progress={props.progress}
          flash={props.flash}
        />
        <Button variant="link" href="/messages">
          {COPY.back}
        </Button>
      </div>
    </Page>
  );
}

// The same page for an unknown id, a stranger and the sender: one answer, no oracle. It names the
// signed-in address so that someone who opened an e-mail link with the wrong account sees why.
function notFound(c: Ctx, id: string, email: string | null): Promise<Response> {
  const next = MESSAGE_ID.test(id) ? `/messages/${id}` : undefined;
  const heading = COPY.notFound.heading;
  if (email === null) {
    return renderStatus(404, c.env.PRODUCT_NAME, {
      shell: "app",
      nav: { signedIn: false },
      copy: {
        heading,
        body: COPY.notFound.bodySignedOut,
        action: COPY.notFound.signIn,
        actionHref: "/connexion",
      },
    });
  }
  return renderStatus(404, c.env.PRODUCT_NAME, {
    shell: "app",
    nav: SIGNED_IN,
    activeNav: "messages",
    copy: {
      heading,
      body: COPY.notFound.body(email),
      action: COPY.notFound.switchAccount,
      actionPost: { path: "/deconnexion", next },
    },
  });
}

function unavailable(c: Ctx): Promise<Response> {
  return renderStatus(404, c.env.PRODUCT_NAME, {
    shell: "app",
    nav: SIGNED_IN,
    activeNav: "messages",
    copy: { ...COPY.unavailable, actionHref: "/messages" },
  });
}

// The refusal of a skill that fails the shared rule (422): fixed copy only, never a character of the
// text, and the one action is the existing same-origin refusal of the message.
function invalidSkill(c: Ctx, id: string): Promise<Response> {
  return renderStatus(400, c.env.PRODUCT_NAME, {
    shell: "app",
    nav: SIGNED_IN,
    activeNav: "messages",
    httpStatus: 422,
    copy: {
      heading: SKILL_COPY.invalid.heading,
      body: SKILL_COPY.invalid.body(c.env.PRODUCT_NAME),
      action: SKILL_COPY.invalid.action,
      actionPost: { path: `/messages/${id}/refuser` },
    },
  });
}

function corrupted(c: Ctx): Promise<Response> {
  return renderStatus(500, c.env.PRODUCT_NAME, {
    shell: "app",
    nav: SIGNED_IN,
    activeNav: "messages",
    copy: { ...COPY.corrupted, actionHref: "/messages" },
  });
}

export async function messageGet(c: Ctx): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const path = `/messages/${id}`;
  const user = await requireUser(c, path);
  if (user instanceof Response) {
    // A malformed id is a 404 for anyone; a valid one sends a visitor to the sign-in page.
    return MESSAGE_ID.test(id) ? user : notFound(c, id, null);
  }
  if (!MESSAGE_ID.test(id)) {
    return notFound(c, id, user.email);
  }
  const view = await getRecipientView(c.env.DB, id, user.id, Date.now());
  if (view.kind === "not_found") {
    return notFound(c, id, user.email);
  }
  if (view.kind === "unavailable") {
    // The text of an installed skill is erased when the person marks it removed or installs a newer
    // version (plan 09-08, B3): its message has no content any more, but their install still has a page
    // and the inbox row still links here. Only the owner's own install row says so.
    const install = await getInstallByMessage(c.env.DB, id, user.id);
    if (install !== null) {
      return renderPage(
        <SkillInstalledPage
          productName={c.env.PRODUCT_NAME}
          installId={install.id}
          flash={flashOf(c)}
        />,
      );
    }
    return unavailable(c);
  }
  const productName = c.env.PRODUCT_NAME;
  const { meta } = view;
  if (view.kind === "consumed") {
    return renderPage(<ConsumedPage productName={productName} meta={meta} />);
  }
  // A consent on the actions of a brief that closed under its reader stays withdrawable from the
  // page they reach (finding 2 of 2026-12-03); a skill has no actions.
  const closedProgress = async (): Promise<RecipientProgress | null> =>
    meta.actionCount > 0 && !meta.isSkill
      ? await progressForRecipient(c.env.DB, id, user.id)
      : null;
  if (view.kind === "superseded") {
    return renderPage(
      <SupersededPage
        productName={productName}
        meta={meta}
        progress={await closedProgress()}
        flash={flashOf(c)}
      />,
    );
  }
  if (view.kind === "delivered") {
    if (meta.isSkill) {
      return skillPreview(c, id, meta, user.id);
    }
    // A new version of a brief (plan 10-07, D155): the line diff of the previous text against this
    // one, both proven against their receipts, or nothing to compare. An earlier version that a
    // newer open one replaces is shown with its notice and no accept form (D156).
    if (meta.versionNo !== null && meta.newerVersionId === null) {
      const ring = await keyringFromEnv(c.env).catch(() => null);
      if (ring === null) {
        return corrupted(c);
      }
      const now = Date.now();
      const opened = await readAccepted(c.env.DB, ring, id);
      if (!opened.ok || opened.recomputedSha256 !== meta.contentSha256) {
        return corrupted(c);
      }
      const previous = await previousCanonicalForRecipient(
        c.env.DB,
        ring,
        id,
        user.id,
        now,
      );
      return renderPage(
        <DecisionPage
          productName={productName}
          meta={meta}
          action={path}
          version={{
            diff:
              previous === null ? null : diffLines(previous, opened.canonical),
          }}
        />,
      );
    }
    return renderPage(
      <DecisionPage productName={productName} meta={meta} action={path} />,
    );
  }
  if (view.kind === "refused") {
    return renderPage(
      <RefusedPage productName={productName} meta={meta} flash={flashOf(c)} />,
    );
  }
  if (view.kind === "recalled" || view.kind === "expired") {
    // A skill the person installed keeps its own page after its sender withdrew the message or its 30
    // days ended (plan 09-09): the inbox link leads there, never to a closed-message page that would
    // hide the steps to deactivate it. Only the owner's own install row says so.
    if (meta.isSkill) {
      const install = await getInstallByMessage(c.env.DB, id, user.id);
      if (install !== null) {
        return renderPage(
          <SkillInstalledPage
            productName={productName}
            installId={install.id}
            flash={flashOf(c)}
          />,
        );
      }
    }
    return renderPage(
      <ClosedPage
        productName={productName}
        meta={meta}
        variant={view.kind}
        progress={await closedProgress()}
        flash={flashOf(c)}
      />,
      { status: 404 },
    );
  }
  if (meta.isSkill) {
    // An accepted skill is an installed skill (S10): the short page points to the install.
    const install = await getInstallByMessage(c.env.DB, id, user.id);
    if (install === null) {
      return unavailable(c);
    }
    return renderPage(
      <SkillInstalledPage
        productName={productName}
        installId={install.id}
        flash={flashOf(c)}
      />,
    );
  }
  // An accepted read-once brief shows no text on a GET: the page is the gate to its single read
  // (plan 10-05, D159), whatever fetches it.
  if (meta.readOnce) {
    return renderPage(
      <ReadOnceGatePage
        productName={productName}
        meta={meta}
        flash={flashOf(c)}
      />,
    );
  }
  const ring = await keyringFromEnv(c.env).catch(() => null);
  if (ring === null) {
    return corrupted(c);
  }
  const opened = await readAccepted(c.env.DB, ring, id);
  // Nothing from the message is shown when it cannot be proven intact.
  if (!opened.ok || opened.recomputedSha256 !== meta.contentSha256) {
    return corrupted(c);
  }
  const thread = await threadFor(c.env.DB, id, user.id, Date.now());
  // A brief with actions: the ticks and the consent of this reader, never anyone else's (D158).
  const progress =
    meta.actionCount > 0
      ? await progressForRecipient(c.env.DB, id, user.id)
      : null;
  return renderPage(
    <ReadingPage
      productName={productName}
      meta={meta}
      opened={opened}
      flash={flashOf(c)}
      thread={thread}
      progress={progress}
    />,
  );
}

// The preview of a delivered skill: opened, proven intact against the receipt hash and validated
// again before anything is drawn. A text that fails any of them shows the corrupted page.
async function skillPreview(
  c: Ctx,
  id: string,
  meta: MessageMeta,
  recipientId: string,
): Promise<Response> {
  const ring = await keyringFromEnv(c.env).catch(() => null);
  if (ring === null) {
    return corrupted(c);
  }
  const opened = await readAccepted(c.env.DB, ring, id);
  if (
    !opened.ok ||
    opened.content.kind !== "skill" ||
    opened.recomputedSha256 !== meta.contentSha256
  ) {
    return corrupted(c);
  }
  const checked = validateSkill(opened.content.skill.text);
  if (!checked.ok) {
    return invalidSkill(c, id);
  }
  if (checked.skill.text !== opened.canonical) {
    return corrupted(c);
  }
  // The version this skill would replace, if the person installed one from the same sender with the
  // same name (S14): shown as a diff, never applied here (GET writes nothing).
  const previous = await findPreviousInstall(c.env.DB, ring, {
    recipientId,
    messageId: id,
    name: checked.skill.name,
  });
  return renderPage(
    <SkillPreviewPage
      productName={c.env.PRODUCT_NAME}
      meta={meta}
      action={`/messages/${id}`}
      skill={{
        name: checked.skill.name,
        description: checked.skill.description,
        text: checked.skill.text,
      }}
      previous={
        previous === null
          ? null
          : { installedAt: previous.install.installedAt, text: previous.text }
      }
    />,
  );
}

async function decide(
  c: Ctx,
  decision: "accepted" | "refused",
): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const id = c.req.param("id") ?? "";
  const path = `/messages/${id}`;
  const user = await requireUser(c, path);
  if (user instanceof Response) {
    return MESSAGE_ID.test(id) ? user : notFound(c, id, null);
  }
  if (!MESSAGE_ID.test(id)) {
    return notFound(c, id, user.email);
  }
  const result = await decideMessage(
    c.env.DB,
    id,
    user.id,
    decision,
    Date.now(),
  );
  if (result.changed) {
    logEvent({ event: "message_decision", messageDecision: decision });
    return redirect(
      decision === "accepted" ? `${path}?msg=accepte` : path,
      303,
    );
  }
  if (result.alreadyDecided) {
    logEvent({ event: "message_decision", messageDecision: "already_decided" });
    return redirect(`${path}?msg=deja-traite`, 303);
  }
  // A stranger, the sender, an unknown or a closed message: the same redirect, the page answers.
  return redirect(path, 303);
}

export function messageAcceptPost(c: Ctx): Promise<Response> {
  return decide(c, "accepted");
}

export function messageRefusePost(c: Ctx): Promise<Response> {
  return decide(c, "refused");
}

type InstallOutcome = NonNullable<
  Parameters<typeof logEvent>[0]["skillInstallOutcome"]
>;

function logInstall(outcome: InstallOutcome): void {
  logEvent({ event: "skill_install", skillInstallOutcome: outcome });
}

// The install of a skill (UI-SPEC P75, decision S10): the only acceptance of a skill, a same-origin
// POST behind the session, never a tool. The core accepts the message and writes the install row in
// one batch; this route only maps the answer to a redirect. A stranger, the sender, a closed message
// and a message that is not a skill all come back to the message page, which answers for them.
export async function messageInstallPost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const id = c.req.param("id") ?? "";
  const path = `/messages/${id}`;
  const user = await requireUser(c, path);
  if (user instanceof Response) {
    return MESSAGE_ID.test(id) ? user : notFound(c, id, null);
  }
  if (!MESSAGE_ID.test(id)) {
    return notFound(c, id, user.email);
  }
  const ring = await keyringFromEnv(c.env).catch(() => null);
  if (ring === null) {
    logInstall("failed");
    return corrupted(c);
  }
  const result = await installSkill(c.env.DB, ring, {
    messageId: id,
    recipientId: user.id,
    now: Date.now(),
  });
  if (result.kind === "installed") {
    logInstall("installed");
    return redirect(`/skills/${result.installId}?msg=installee`, 303);
  }
  if (result.kind === "already_decided") {
    logInstall("already_decided");
    return redirect(`${path}?msg=deja-traite`, 303);
  }
  if (result.kind === "not_found") {
    logInstall("not_found");
    return redirect(path, 303);
  }
  if (result.kind === "invalid") {
    logInstall("refused");
    return invalidSkill(c, id);
  }
  logInstall("failed");
  return corrupted(c);
}

// The single read of a read-once brief on the web (UI-SPEC D159, P91): a same-origin POST behind the
// session, never a GET. consumeReadOnce proves the text, then one batch erases it and marks the read;
// the answer is the reading page, once, never cached. A second read, a read by Claude that came
// first, a closed message and a plain brief all go back to the message page, which answers for them.
export async function messageReadOncePost(c: Ctx): Promise<Response> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const id = c.req.param("id") ?? "";
  const path = `/messages/${id}`;
  const user = await requireUser(c, path);
  if (user instanceof Response) {
    return MESSAGE_ID.test(id) ? user : notFound(c, id, null);
  }
  if (!MESSAGE_ID.test(id)) {
    return notFound(c, id, user.email);
  }
  const now = Date.now();
  const view = await getRecipientView(c.env.DB, id, user.id, now);
  if (view.kind === "not_found") {
    return notFound(c, id, user.email);
  }
  if (
    view.kind !== "accepted" ||
    !view.meta.readOnce ||
    view.meta.readAt !== null
  ) {
    return redirect(path, 303);
  }
  const ring = await keyringFromEnv(c.env).catch(() => null);
  if (ring === null) {
    return corrupted(c);
  }
  // The whole page (its thread, its HTML) is built inside the render hook, before the batch that
  // erases (finding 3 of 2026-12-03): a failure while building throws out of consumeReadOnce with
  // the text still unread and intact on the server, never after the only copy was destroyed.
  const built: { page?: Response } = {};
  const result = await consumeReadOnce(c.env.DB, ring, id, user.id, now, {
    surface: "web",
    render: async (opened) => {
      const thread = await threadFor(c.env.DB, id, user.id, now);
      const page = await renderPage(
        <ReadingPage
          productName={c.env.PRODUCT_NAME}
          meta={view.meta}
          opened={opened}
          flash={undefined}
          thread={thread}
          readOnceNow
        />,
        // Never cached: the page holds the only copy a reader will ever get (P6, T-10-21).
        { headers: new Headers({ "Cache-Control": "no-store" }) },
      );
      built.page = page;
      return await page.clone().text();
    },
  });
  if (!result.ok || built.page === undefined) {
    return redirect(path, 303);
  }
  return built.page;
}

// The ticks and the consent of the actions of a brief (plan 10-10, F8, G20, UI-SPEC P92): two
// same-origin POSTs behind the session, the recipient in the WHERE of the write. The sender, a
// stranger, an unknown id, a message that is not accepted and a brief without actions all get the
// 404 page of the message and nothing changes; a message that closed under the reader (expiry,
// recall) goes back to its page, which says so.
const MAX_PROGRESS_BODY_BYTES = 8192;

async function progressContext(
  c: Ctx,
): Promise<
  Response | { id: string; path: string; user: { id: string; email: string } }
> {
  if (!isSameOriginPost(c.req.raw, c.env)) {
    return renderStatus(403, c.env.PRODUCT_NAME);
  }
  const id = c.req.param("id") ?? "";
  const path = `/messages/${id}`;
  const user = await requireUser(c, path);
  if (user instanceof Response) {
    return MESSAGE_ID.test(id) ? user : notFound(c, id, null);
  }
  if (!MESSAGE_ID.test(id)) {
    return notFound(c, id, user.email);
  }
  return { id, path, user };
}

async function progressFormBody(c: Ctx): Promise<Record<string, unknown>> {
  const declared = c.req.header("content-length");
  if (declared !== undefined && Number(declared) > MAX_PROGRESS_BODY_BYTES) {
    return {};
  }
  try {
    return await c.req.parseBody();
  } catch {
    return {};
  }
}

async function progressRefused(
  c: Ctx,
  id: string,
  path: string,
  user: { id: string; email: string },
): Promise<Response> {
  const view = await getRecipientView(c.env.DB, id, user.id, Date.now());
  if (
    view.kind === "recalled" ||
    view.kind === "expired" ||
    view.kind === "superseded"
  ) {
    return redirect(path, 303);
  }
  return notFound(c, id, user.email);
}

export async function messageActionsPost(c: Ctx): Promise<Response> {
  const context = await progressContext(c);
  if (context instanceof Response) {
    return context;
  }
  const { id, path, user } = context;
  const body = await progressFormBody(c);
  const positions: number[] = [];
  for (const name of Object.keys(body)) {
    const match = /^action-([0-9]{1,2})$/.exec(name);
    if (match?.[1] !== undefined) {
      positions.push(Number(match[1]));
    }
  }
  const changed = await markProgress(
    c.env.DB,
    id,
    user.id,
    positions,
    Date.now(),
  );
  if (!changed) {
    return progressRefused(c, id, path, user);
  }
  logEvent({ event: "action_progress", progressOutcome: "marked" });
  return redirect(`${path}?msg=avancement-enregistre#actions`, 303);
}

export async function messageProgressPost(c: Ctx): Promise<Response> {
  const context = await progressContext(c);
  if (context instanceof Response) {
    return context;
  }
  const { id, path, user } = context;
  const body = await progressFormBody(c);
  const wanted = body.partager;
  if (wanted !== "1" && wanted !== "0") {
    return redirect(path, 303);
  }
  const share = wanted === "1";
  const changed = await setConsent(c.env.DB, id, user.id, share, Date.now());
  if (!changed) {
    return progressRefused(c, id, path, user);
  }
  logEvent({
    event: "action_progress",
    progressOutcome: share ? "shared" : "unshared",
  });
  return redirect(
    `${path}?msg=${share ? "avancement-partage" : "avancement-arrete"}#actions`,
    303,
  );
}

async function sessionUser(c: Ctx) {
  try {
    return await readSession(c.env, c.req.raw);
  } catch {
    return null;
  }
}

// The file of the accepted message (UI-SPEC P16): the canonical text, byte for byte, as an
// attachment that no browser may interpret (nosniff, a CSP that allows nothing, no sandbox
// escape, no cache). Every refusal is a page for a browser and carries nothing of the message;
// the file is refused past the validity like the page (decision A1).
export async function messageOriginalGet(c: Ctx): Promise<Response> {
  const id = c.req.param("id") ?? "";
  const user = await sessionUser(c);
  if (user === null) {
    return notFound(c, id, null);
  }
  if (!MESSAGE_ID.test(id)) {
    return notFound(c, id, user.email);
  }
  const view = await getRecipientView(c.env.DB, id, user.id, Date.now());
  // A recalled or expired message is as unavailable for the file as for Claude: 404, no text.
  if (
    view.kind === "unavailable" ||
    view.kind === "recalled" ||
    view.kind === "expired"
  ) {
    return unavailable(c);
  }
  // The file of the generic reading is never a way to read a skill: the installed copy and its
  // archive are on the skill page (S10).
  // A read-once brief has no file, before or after its read (plan 10-05, D159, T-10-22): the 404
  // page, the same as for a stranger.
  if (view.kind !== "accepted" || view.meta.isSkill || view.meta.readOnce) {
    return notFound(c, id, user.email);
  }
  const ring = await keyringFromEnv(c.env).catch(() => null);
  const opened = ring === null ? null : await readAccepted(c.env.DB, ring, id);
  if (
    opened === null ||
    !opened.ok ||
    opened.recomputedSha256 !== view.meta.contentSha256
  ) {
    return corrupted(c);
  }
  return new Response(opened.canonical, {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="brief-${id}.md"`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
    },
  });
}
