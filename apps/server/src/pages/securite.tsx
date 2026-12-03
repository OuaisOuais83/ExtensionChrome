// Public confidentiality page, served at /securite and /security (same handler, no redirect).
// Tense rule for every sentence: either it describes a mechanism the deployment delivers, in the
// present tense, or it is written in the future tense. Phase 3 delivers sending, encrypted storage
// with a key per message and the web reading. Phase 4 delivers the reading in Claude with its
// guards (acceptance only on the web, untrusted presentation, held sends, caps): the two sections
// « Quand votre Claude lit un message reçu » and « Ce que ces règles ne garantissent pas » are
// therefore in the present tense, and the second one says what these rules do not guarantee.
// Phase 04.1 delivers the browser notifications (opt-in, revocable on the page Notifications,
// encrypted payload limited to the verified address of the sender): the browser-notifications
// section is therefore in the present tense. Phase 5 delivers the hourly erasure of closed
// messages, the recall by the sender, the sender's follow-up and the deletion and blocking of a
// contact: the two sections placed after the limits are therefore in the present tense, and the
// statement quoted above holds nothing back any more.
// Phase 6 delivers the invitation of a person who has no account yet: the section « Si quelqu'un
// vous a invité(e) » (id invitations) is therefore in the present tense and rendered only while
// invitations are open (the flag on and both legal values filled). It is addressed to the invited
// person, who may never have used the service, and it says what is kept, for how long and how to
// object. [À VALIDER PAR UN JURISTE] (UI-SPEC D69): the whole section is held for a legal review
// before the public launch; the marker is a contract note, never rendered, and the flag stays off
// in production until that review is done (owner decision).
// Phase 9 delivers the sharing of skills (a received skill is read raw on the web, installed only by
// its recipient, held while installed, kept as a sealed copy until the person marks it removed, and
// withdrawable by its sender): the section « Skills reçues » (id skills) is therefore in the present
// tense, always rendered, and says in its last paragraphs what none of this covers.
// Phase 10 delivers the comfort of the briefs (a new version that erases the earlier texts at the
// recipient's acceptance, send lists no tool returns to Claude, actions whose progress is shown only
// under a consent that can be withdrawn, and read-once): the section « Versions, listes, actions et
// lecture unique » (id versions-listes-actions) is therefore in the present tense, always rendered,
// and says in its last paragraphs what read-once does not cover.
// Phase 11 delivers the reading by ChatGPT (Business, Enterprise and Edu plans) and by Le Chat of
// Mistral: the section « Avec ChatGPT ou Le Chat » (id autres-assistants) is therefore in the present
// tense, always rendered, and says that the rules of this page are applied by the server whatever the
// assistant, that the assistant's own approval prompt is one more layer the person may weaken, that
// what the assistant does with a read brief is its editor's matter, and which two assistants are not
// supported and why.
// No sentence of this page may promise that an attack is impossible (UI-SPEC D31, D35).
import { ACTION_LIMITS, CONFIDENTIALITY_STATEMENT_FR } from "@relay/shared";
import {
  INVITE_LIMITS,
  invitationsOpen,
  legalValues,
} from "../core/invite/config.ts";
import {
  fmtDuration,
  PENDING_TTL_MS,
  TAINT_TTL_MS,
} from "../core/policy/egress.ts";
import { MESSAGE_TTL_MS } from "../core/send-message.ts";
import { Card } from "../ui/components.tsx";
import { fr, type NavState, Page, renderPage } from "../ui/page.tsx";

interface Section {
  title: string;
  // Anchor of the heading, for a link from another page (the confirmation page links to limites).
  id?: string;
  paragraphs: string[];
  quote?: true;
  // A last paragraph made of one link, for a section that points to another page.
  link?: { label: string; href: string };
}

// What the page reads from the configuration: the product name, and the three values that decide
// whether the invitees' notice exists and fill its placeholders.
export type SecuriteEnv = Pick<
  Env,
  | "PRODUCT_NAME"
  | "INVITATIONS_ENABLED"
  | "LEGAL_RESPONSABLE"
  | "LEGAL_CONTACT_RGPD"
>;

// The notice of the invited person (UI-SPEC « /securite new section »). The two durations come
// from INVITE_LIMITS: the validity of a link, and that validity plus the grace after which the
// row itself is deleted.
function invitationsSection(env: SecuriteEnv): Section {
  const product = env.PRODUCT_NAME;
  const { responsable, contactRgpd } = legalValues(env);
  const ttl = fmtDuration(INVITE_LIMITS.linkTtlMs);
  const deleteAfter = fmtDuration(
    INVITE_LIMITS.linkTtlMs + INVITE_LIMITS.purgeGraceMs,
  );
  return {
    title: "Si quelqu'un vous a invité(e)",
    id: "invitations",
    paragraphs: [
      `Un utilisateur de ${product} peut vous envoyer un message avant que vous ayez un compte. Il nous donne alors votre adresse e-mail et vous transmet lui-même un lien. Nous ne vous écrivons pas pour cela.`,
      `Responsable du traitement : ${responsable}. Contact pour vos données : ${contactRgpd}.`,
      "Ce que nous gardons avant que vous agissiez : une empreinte de votre adresse (pas l'adresse elle-même), une version masquée visible par l'expéditeur seul (première lettre et domaine), et le message, chiffré. Le but : vous transmettre le message de l'expéditeur, vérifier qu'il vous est destiné et empêcher les abus. Base légale : notre intérêt légitime et celui de l'expéditeur à vous transmettre ce message.",
      `Si vous ne faites rien, l'invitation expire après ${ttl} et ces données sont effacées au plus tard ${deleteAfter} après l'envoi.`,
      "Quand vous indiquez votre adresse et demandez un code, nous vous envoyons ce code par notre prestataire d'e-mail. Si vous le saisissez, votre compte est créé. Si vous acceptez l'invitation, l'expéditeur voit votre adresse et le nom que vous avez choisi, puis confirme le contact.",
      `Vous pouvez refuser une invitation depuis la page du lien sans créer de compte. Pour ne plus recevoir aucune invitation, vous pouvez le demander après avoir prouvé votre adresse, ou en écrivant à ${contactRgpd} ; nous gardons alors une empreinte de votre adresse pour respecter ce choix, jusqu'à ce que vous nous demandiez le contraire. Vous pouvez aussi exercer vos droits d'accès, d'effacement et d'opposition auprès de ${contactRgpd}, et adresser une réclamation à la CNIL.`,
      "Ces données sont hébergées dans l'Union européenne.",
    ].map(fr),
  };
}

// The received skills (plan 09-10, decision S23, UI-SPEC « /securite new section »). Every sentence is
// a mechanism the code delivers, proved by the suites of plans 09-04 to 09-09, or a limit it cannot
// remove. The validity of a message is the runtime constant. No sentence says a skill is safe.
function skillsSection(env: SecuriteEnv): Section {
  const product = env.PRODUCT_NAME;
  const lifetime = fmtDuration(MESSAGE_TTL_MS);
  // How long one held request stays confirmable (the rule itself has no time limit): the runtime
  // constant, never a literal.
  const pending = fmtDuration(PENDING_TTL_MS);
  return {
    title: "Skills reçues",
    id: "skills",
    paragraphs: [
      `Une skill est un fichier d'instructions, SKILL.md, que votre Claude peut suivre dans vos conversations sans vous redemander. Un contact confirmé peut vous en envoyer une ; ${product} ne l'installe jamais à votre place.`,
      `Avant toute installation, vous lisez le texte de la skill tel qu'il est écrit, en texte brut, sur une page web de ce service, avec l'adresse e-mail vérifiée de l'expéditeur et l'empreinte du fichier. ${product} n'affiche pas la skill mise en forme et n'exécute rien de ce qu'elle contient. Avant l'installation, votre Claude ne voit que des informations produites par le service (l'adresse e-mail vérifiée de l'expéditeur, la date et la taille) et le nom que l'expéditeur a lui-même choisi, présenté comme non vérifié, jamais le texte de la skill. Aucun outil du service ne permet d'installer, d'activer ou d'accepter une skill : vous l'installez vous-même sur le web, puis vous importez le fichier .zip dans votre Claude.`,
      `Chaque envoi d'une skill est confirmé par son expéditeur sur une page web avant de partir : il y voit le texte exact et l'empreinte SHA-256 du fichier, calculée par ${product}.`,
      `Tant qu'une skill reçue est installée sur votre compte, chaque envoi demandé par votre Claude (brief, réponse, invitation, skill) est retenu : il ne part que si vous le confirmez sur une page web de ce service dans les ${pending} qui suivent la demande ; passé ce délai, la demande expire sans rien envoyer. Cette règle s'applique à toute heure, sans limite de durée. Aucun outil du service ne peut donner cette confirmation. Cette règle prend fin quand vous avez marqué chaque skill reçue comme retirée de votre Claude, sur la page de la skill ; le retrait par l'expéditeur ne la lève pas.`,
      `Quand vous installez une skill, nous gardons une copie chiffrée de son texte, avec une clé propre, pour que vous puissiez télécharger de nouveau le fichier .zip et comparer une nouvelle version, même après les ${lifetime} de validité du message. Cette copie est effacée, avec le message d'origine de la skill, quand vous marquez la skill comme retirée de votre Claude ou quand vous installez une version qui la remplace. Elle disparaît aussi avec votre compte s'il est supprimé.`,
      "L'expéditeur peut retirer une skill qu'il a envoyée, même installée ou lue. Son message est alors effacé chez nous immédiatement. Si vous l'aviez installée, vous recevez un e-mail qui ne contient que son adresse e-mail vérifiée, la date d'envoi et un lien vers la page de la skill. Nous gardons votre copie jusqu'à ce que vous la marquiez retirée de votre Claude, pour vous montrer laquelle désactiver ; le téléchargement du fichier est alors coupé.",
      "Ce que ces règles ne couvrent pas, pour une skill :",
      `Une skill peut rester active dans votre Claude après son retrait chez nous : ${product} ne peut pas retirer une skill de votre Claude, ni de ses copies en cache. Seule sa désactivation par vous, dans Claude, l'arrête.`,
      `Une skill peut faire agir votre Claude par vos autres connecteurs, par exemple une messagerie, des documents ou un navigateur. ${product} ne contrôle que son propre canal.`,
      `L'analyse automatique repère des motifs courants (liens, commandes de téléchargement ou d'exécution, secrets, formules de dissimulation, caractères invisibles) et les signale sur la page. Elle ne prouve rien : une skill sans signalement peut être dangereuse, et ${product} n'indique jamais qu'une skill est fiable.`,
      `Dans Claude Code, en mode automatique, une skill peut se charger sans vous demander. Dans cette version, ${product} ne sert aucune skill à votre Claude : c'est vous qui importez le fichier, et une skill installée ne peut être relue par votre Claude que comme un message reçu, présentée comme une donnée. Nous ne pouvons pas imposer à votre Claude Code de vous demander son accord.`,
      `L'intégrité est attestée par ${product}, elle n'est pas signée par l'expéditeur : l'empreinte SHA-256 est calculée par le service, et le même fichier se retrouve dans le .zip. Une signature de l'expéditeur n'existe pas encore.`,
    ].map(fr),
  };
}

// The comfort of the briefs (plan 10-12, decision G32, UI-SPEC D151). Every sentence is a mechanism
// the code delivers, proved by the suites of plans 10-05 to 10-11, or a limit it cannot remove: a
// read-once text that was displayed stays where it was displayed, and an answer that never arrived
// cannot be read again. The vocabulary is the one of the UI-SPEC; « effacé de {produit} » says what
// the server does and nothing more. No sentence promises, none says end to end.
function briefComfortSection(env: SecuriteEnv): Section {
  const product = env.PRODUCT_NAME;
  return {
    title: "Versions, listes, actions et lecture unique",
    id: "versions-listes-actions",
    paragraphs: [
      "Un expéditeur peut remplacer un brief par une nouvelle version, l'envoyer à une liste de ses contacts, y joindre des actions à suivre ou le marquer à lecture unique. La nouvelle version, les actions et la lecture unique s'affichent sur la page de décision avant que vous acceptiez le message.",
      `Quand vous acceptez une nouvelle version d'un brief, le texte des versions précédentes est effacé de ${product}, avec leurs clés, et votre Claude ne lit plus que la dernière version. Un expéditeur qui envoie une version n'efface rien : seule votre acceptation efface. Dès que vous l'avez acceptée, une nouvelle version ne peut plus être rappelée par son expéditeur, même si votre Claude ne l'a pas encore lue. Un texte déjà affiché, copié, téléchargé ou lu par votre Claude reste là où il se trouve.`,
      "Une liste d'envoi regroupe des contacts confirmés de l'expéditeur et se gère sur le web. Un brief envoyé à une liste part en un message séparé par membre : aucun membre ne voit les autres membres ni le nom de la liste. Chaque envoi à une liste est confirmé par l'expéditeur sur une page web qui montre l'adresse vérifiée de chaque destinataire, même sans lecture préalable ; aucun outil du service ne peut donner cette confirmation.",
      "Aucun outil du service ne renvoie à votre Claude le nom d'une liste ni la liste de ses membres : il désigne la liste par le nom que vous lui avez donné, et le service lui répond par un nombre de membres et un lien de confirmation. Une fois envoyés, les messages figurent dans le suivi de vos envois comme les autres, avec la mention « Envoyé via une liste ».",
      `Un brief peut contenir jusqu'à ${ACTION_LIMITS.items.max} actions à suivre. Le destinataire les coche sur le web ; votre Claude ne peut ni les cocher ni partager l'avancement. L'expéditeur ne voit l'avancement que si le destinataire a choisi de le partager, et ce choix se retire à tout moment sur la page du message, même après la fermeture du brief : l'expéditeur ne voit alors plus rien de l'avancement, pas même un nombre. Il n'en voit plus rien non plus quand le brief est rappelé, expire ou est remplacé par une version acceptée. Même sans partage, les cases cochées sont enregistrées dans le compte du destinataire, sans le texte des actions.`,
      `Un brief à lecture unique est effacé de ${product} dès sa première lecture, sur le web ou par votre Claude : ni le destinataire ni l'expéditeur ne peuvent le rouvrir. Une fois le brief envoyé, la page de suivi de l'expéditeur n'affiche jamais son texte, ni avant ni après sa lecture. Tant qu'il n'est pas lu, l'expéditeur peut le rappeler et il expire comme un autre message.`,
      "Ce que la lecture unique ne couvre pas :",
      `Ce qui a été lu reste là où il a été affiché : une capture d'écran, un texte copié ou la conversation de votre Claude gardent ce qui a été lu. ${product} n'efface que sa propre copie.`,
      "Une réponse perdue ne peut pas être relue : si la page se ferme, si la connexion coupe ou si la conversation de votre Claude s'interrompt après la lecture, le texte est déjà effacé et personne ne peut le relire. Choisissez le moment de la lecture.",
    ].map(fr),
  };
}

// The other assistants (plan 11-07, decisions G14 and F12, UI-SPEC D178). The protections are the
// server's and do not read the assistant (proved by policy-blind.test.ts); the prompt of the
// assistant is one more layer, never counted on; what the assistant does with a read brief is not
// ours. Copilot and Gemini are named as not supported, with one sentence of reason each. No sentence
// promises, none says end to end.
function otherAssistantsSection(env: SecuriteEnv): Section {
  const product = env.PRODUCT_NAME;
  return {
    title: "Avec ChatGPT ou Le Chat",
    id: "autres-assistants",
    paragraphs: [
      `${product} marche aussi avec ChatGPT (plans Business, Enterprise et Edu) et avec Le Chat de Mistral. Les règles de cette page sont appliquées par le serveur de ${product} et sont les mêmes quel que soit l'assistant : vous acceptez chaque message ici avant qu'il soit lu, l'assistant le reçoit encadré comme contenu non vérifié, et après une lecture tout envoi attend votre confirmation sur ce site.`,
      `Chaque assistant demande aussi votre accord avant d'utiliser un outil. C'est une protection de plus, que vous pouvez affaiblir dans ses réglages ; celles de ${product} ne dépendent pas de ces réglages.`,
      "Ce que l'assistant fait d'un brief après l'avoir lu (mémoire, autres connecteurs, conservation) relève d'OpenAI ou de Mistral AI, comme pour Claude il relève d'Anthropic.",
      "Microsoft Copilot et Google Gemini ne sont pas pris en charge : le premier n'accepte un connecteur que par l'administrateur d'une organisation Microsoft 365, le second réserve ses applications personnalisées aux États-Unis et à l'anglais.",
    ].map(fr),
    link: { label: "Guides des autres assistants", href: "/assistants" },
  };
}

function sections(env: SecuriteEnv): Section[] {
  const productName = env.PRODUCT_NAME;
  // The window is the runtime constant, never a literal duration.
  const window = fmtDuration(TAINT_TTL_MS);
  // The validity of a message, the same constant that sets expires_at at send time.
  const lifetime = fmtDuration(MESSAGE_TTL_MS);
  return [
    {
      title: "Où en est le service",
      paragraphs: [
        "Le service est en phase de test : depuis votre Claude, vous pouvez envoyer un brief à un contact confirmé, qui l'accepte ou le refuse, puis le lit sur le web.",
      ],
    },
    {
      title: "Notre promesse",
      paragraphs: [CONFIDENTIALITY_STATEMENT_FR],
      quote: true,
    },
    {
      title: "Ce que le service verra",
      paragraphs: [
        "Quand votre Claude envoie un brief, notre serveur le reçoit en clair, le chiffre avec une clé propre au message et ne conserve que la version chiffrée. Quand votre contact l'ouvre sur le web après l'avoir accepté, le serveur le déchiffre en mémoire pour l'afficher. Anthropic voit le brief, puisque c'est votre Claude qui l'écrit.",
        "Le serveur détient la clé qui protège ces clés : il peut donc déchiffrer un message, et ne le fait que pour l'afficher à son destinataire.",
      ],
    },
    {
      title: "Ce que nous ne faisons pas",
      paragraphs: [
        "Nous ne journalisons que des métadonnées techniques, jamais de contenu. La conservation des journaux proposée par notre hébergeur (Workers Logs) est désactivée et le service n'exporte ses journaux vers aucun stockage.",
        "Aucune publicité n'apparaît dans les résultats de nos outils. Aucun outil du service ne lit l'historique de vos conversations.",
        "Aucune action ne sera jamais déclenchée automatiquement à l'arrivée d'un message.",
      ],
    },
    {
      title: "Quand votre Claude lit un message reçu",
      paragraphs: [
        "Votre Claude ne peut lire un message reçu qu'après que vous l'avez accepté vous-même, sur une page web de ce service. Aucun outil du service ne permet d'accepter un message. Avant l'acceptation, votre Claude ne voit que des informations produites par le service (l'adresse e-mail vérifiée de l'expéditeur, la date et la taille), et le nom que l'expéditeur a lui-même choisi, présenté comme non vérifié, filtré et limité en longueur.",
        "Quand votre Claude lit un message accepté, le texte lui arrive présenté comme écrit par quelqu'un d'autre, entre des repères choisis au hasard à chaque lecture. Nous retirons d'abord les caractères invisibles et nous neutralisons les images et les liens écrits en Markdown.",
        `Après chaque lecture d'un message, tout envoi demandé par votre Claude reste en attente pendant ${window} : il ne part que si vous le confirmez sur une page web de ce service, où vous voyez le destinataire et le texte exact. Aucun outil du service ne peut donner cette confirmation.`,
        "Les envois sont aussi plafonnés par compte, par heure, par jour et par destinataire. Au-delà, l'envoi est refusé et rien ne part.",
      ].map(fr),
    },
    {
      title: "Ce que ces règles ne garantissent pas",
      id: "limites",
      paragraphs: [
        "Ces règles réduisent le risque qu'un message cherche à diriger votre Claude ; elles ne le suppriment pas. Nous ne pouvons pas promettre qu'un texte reçu n'influencera jamais votre Claude.",
        `La confirmation s'applique pendant ${window} après la dernière lecture. Si une même conversation se poursuit plus longtemps, les envois suivants ne demandent plus de confirmation.`,
        "Si un agent pilote votre navigateur à votre place, il peut ouvrir la page de confirmation et la valider. Cette page est la meilleure protection que nous offrons aujourd'hui ; ce n'est pas une garantie absolue.",
        "Ces règles ne concernent que ce service. Elles ne contrôlent pas ce que votre Claude fait avec vos autres connecteurs, par exemple une messagerie, des documents ou un navigateur.",
      ].map(fr),
    },
    {
      title: "Durée de conservation et rappel",
      id: "conservation",
      paragraphs: [
        `Chaque message reste lisible ${lifetime} après son envoi. Passé ce délai, il ne peut plus être ouvert, ni sur le web ni dans Claude, et son contenu chiffré est effacé dans l'heure qui suit.`,
        "Un message refusé est effacé de la même façon dans l'heure qui suit le refus. Un message rappelé par son expéditeur est effacé immédiatement.",
        "L'expéditeur peut rappeler un message tant que le destinataire ne l'a pas transmis à son Claude. Un message déjà transmis ne peut plus être rappelé : ce que Claude a reçu ne peut pas lui être retiré.",
        "L'effacement ne s'étend pas aux copies : un texte déjà affiché sur le web, copié, téléchargé ou transmis à Claude reste là où il se trouve.",
        "Ce que nous gardons : pour chaque message, les comptes de l'expéditeur et du destinataire, les dates, la taille, l'état et l'empreinte SHA-256, pour que chacun puisse suivre ses envois et ses réceptions. Ces informations ne contiennent rien du texte.",
      ].map(fr),
    },
    {
      title: "Suivi des envois et contacts",
      paragraphs: [
        "L'expéditeur d'un message voit s'il a été livré, accepté ou refusé, et quand il a été transmis au Claude du destinataire, avec les dates. Il ne voit pas si le texte a été lu en entier.",
        "Vous pouvez supprimer ou bloquer un contact à tout moment depuis « Contacts ». Un contact supprimé ou bloqué ne peut plus vous envoyer de message, et vous ne pouvez pas accepter l'invitation d'un contact bloqué. Dans les deux cas, ses messages qui attendaient encore votre décision sont fermés et leur texte est effacé.",
        "Nous ne prévenons pas la personne concernée. Juste après une suppression ou un blocage, elle voit la même chose dans les deux cas : vous ne figurez plus dans ses contacts, et ses messages que vous n'aviez pas encore acceptés apparaissent comme expirés. Ensuite, si elle vous invite à nouveau, son invitation reste sans réponse après un blocage ; après une suppression, elle peut recevoir une réponse ou rester sans réponse. Une réponse lui montre donc qu'elle n'était pas bloquée ; un silence ne lui apprend rien.",
        "Le rappel, la suppression et le blocage se font uniquement sur les pages web de ce service : aucun outil de votre Claude ne peut les déclencher. Les messages que vous avez envoyés avant une suppression ou un blocage restent chez la personne concernée, qui peut encore les accepter ou les refuser ; pour les retirer, rappelez-les tant qu'ils ne sont pas transmis à son Claude.",
      ].map(fr),
    },
    // After the phase-5 sections, before the places the data lives; absent while invitations are
    // closed, so a flag-off deployment shows the page exactly as before.
    ...(invitationsOpen(env) ? [invitationsSection(env)] : []),
    // Phase 9: after the invitations, before the places the data lives; always rendered.
    skillsSection(env),
    // Phase 10: right after the skills; always rendered.
    briefComfortSection(env),
    // Phase 11: right after the comfort section, before the places the data lives; always rendered.
    otherAssistantsSection(env),
    {
      title: "Où sont vos données",
      paragraphs: [
        "Base de données et stockage de fichiers : créés dans la juridiction Union européenne de l'hébergeur.",
        "Messages : stockés chiffrés dans la base (juridiction Union européenne), avec les seules métadonnées utiles au reçu (taille, empreinte SHA-256, dates).",
        "Journaux : Workers Logs désactivés, aucun export ; le flux wrangler tail n'est pas stocké par le service.",
        "Le registre des connexions, un stockage clé-valeur mondial chez l'hébergeur, ne contient que des jetons hachés, l'enregistrement des applications Claude connectées et un identifiant de compte opaque : aucune adresse e-mail, aucun nom, aucun contenu.",
      ],
    },
    {
      title: "Notifications du navigateur",
      id: "notifications",
      paragraphs: [
        "Si vous activez les notifications de votre navigateur sur la page Notifications, nous enregistrons l'adresse d'abonnement que votre navigateur nous fournit et ses clés, dans la même base de données, dans l'Union européenne. Nous les effaçons quand vous désactivez les notifications, quand votre navigateur les refuse, après des échecs répétés, ou avec votre compte.",
        // [À VALIDER PAR UN JURISTE] (research A9): the transfer wording below, about the notification
        // services outside the Union, must be reviewed before the public launch. Not rendered.
        "Chaque notification passe par le service de notification de l'éditeur de votre navigateur : Google pour Chrome et la plupart des navigateurs basés sur Chromium, Mozilla pour Firefox, Apple pour Safari, Microsoft pour Edge sous Windows. Ce service peut se trouver hors de l'Union européenne. Il voit qu'une notification vous est envoyée et à quel moment ; son contenu est chiffré pour votre navigateur, et ce service ne peut pas le lire.",
        "Une notification contient seulement l'adresse e-mail vérifiée de l'expéditeur. Elle ne contient jamais le titre ni le texte du message, ni le nom choisi par l'expéditeur. Les notifications sont facultatives : l'e-mail d'arrivée reste envoyé.",
      ].map(fr),
    },
    {
      title: "Qui sommes-nous",
      paragraphs: [
        `${productName} fonctionne avec Claude ; ce service n'est pas affilié à Anthropic.`,
        "Contact : le porteur du projet, dont l'adresse est communiquée aux testeurs invités.",
      ],
    },
  ];
}

// hono/jsx escapes every interpolated string.
function SecuritePage(props: { env: SecuriteEnv; nav?: NavState }) {
  const productName = props.env.PRODUCT_NAME;
  return (
    <Page
      title="Sécurité et confidentialité"
      productName={productName}
      shell="app"
      nav={props.nav}
      activeNav="securite"
    >
      <article class="prose">
        <header>
          <h1>{`Sécurité et confidentialité — ${productName}`}</h1>
        </header>
        {sections(props.env).map((section) => (
          <section>
            <h2 id={section.id}>{section.title}</h2>
            {section.quote ? (
              <Card>
                <blockquote>{section.paragraphs[0]}</blockquote>
              </Card>
            ) : (
              section.paragraphs.map((paragraph) => <p>{paragraph}</p>)
            )}
            {section.link ? (
              <p>
                <a href={section.link.href}>{section.link.label}</a>
              </p>
            ) : null}
          </section>
        ))}
      </article>
    </Page>
  );
}

export function renderSecuritePage(
  env: SecuriteEnv,
  nav?: NavState,
): Promise<Response> {
  return renderPage(SecuritePage({ env, nav }));
}
