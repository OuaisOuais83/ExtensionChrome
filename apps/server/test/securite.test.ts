import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { ACTION_LIMITS, CONFIDENTIALITY_STATEMENT_FR } from "@relay/shared";
import { describe, expect, it } from "vitest";
import { INVITE_LIMITS } from "../src/core/invite/config.ts";
import {
  fmtDuration,
  PENDING_TTL_MS,
  TAINT_TTL_MS,
} from "../src/core/policy/egress.ts";
import { MESSAGE_TTL_MS } from "../src/core/send-message.ts";
import { renderSecuritePage } from "../src/pages/securite.tsx";
import securiteSource from "../src/pages/securite.tsx?raw";
import {
  BASE,
  connectAndGetToken,
  getJson,
  mcpRpc,
} from "./helpers/oauth-flow.ts";
import { installedSkillPair } from "./helpers/phase9.ts";
import phase4Snapshot from "./securite-phase4.snapshot.json";

// The forbidden wording lives here and nowhere else: neither the shared constant nor the page
// may carry it (PLAT-03). Phase 3 delivers encryption at rest with a server-held key, not
// end-to-end encryption.
const FORBIDDEN_WORDING = /bout\s+en\s+bout|end[-\s]?to[-\s]?end|\bE2E\b/i;

// hono/jsx escapes text nodes; decode the five entities so the assertions read like the page.
function decodeEntities(html: string): string {
  return html
    .replaceAll("&#39;", "'")
    .replaceAll("&quot;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

// The new sections go through fr(): their sentences carry no-break spaces before « : ; ? » and
// inside the guillemets. `flat` reads them with ordinary spaces; `text` stays byte-exact.
function flatten(text: string): string {
  return text.replaceAll("\u00a0", " ").replaceAll("\u202f", " ");
}

async function getPage(path: string): Promise<{
  response: Response;
  html: string;
  text: string;
  flat: string;
}> {
  const response = await SELF.fetch(`${BASE}${path}`, { redirect: "manual" });
  const html = await response.text();
  const text = decodeEntities(html);
  return { response, html, text, flat: flatten(text) };
}

// The single wording, exactly (UI-SPEC P30, PLAT-03). Phase 5 delivers the destruction of the
// expired ciphertext, so the sentence is in the present tense.
const STATEMENT_PHASE_5 =
  "Chaque message est chiffré en transit et au repos, avec une clé propre à chaque message, et aucun contenu n'apparaît dans les journaux. Chaque message a une durée de validité : passé ce délai, il ne peut plus être accepté ni lu, et son contenu chiffré est effacé.";

describe("CONFIDENTIALITY_STATEMENT_FR", () => {
  it("is exactly the phase-5 wording, with an ASCII apostrophe", () => {
    expect(CONFIDENTIALITY_STATEMENT_FR).toBe(STATEMENT_PHASE_5);
    expect(CONFIDENTIALITY_STATEMENT_FR).not.toContain("\u2019");
    expect(CONFIDENTIALITY_STATEMENT_FR).toContain("effacé");
    expect(CONFIDENTIALITY_STATEMENT_FR).not.toContain("La destruction");
  });

  it("stays in the present tense: no future, no deletion word", () => {
    expect(CONFIDENTIALITY_STATEMENT_FR).toContain(
      "est chiffré en transit et au repos",
    );
    expect(CONFIDENTIALITY_STATEMENT_FR).toContain(
      "ne peut plus être accepté ni lu",
    );
    expect(CONFIDENTIALITY_STATEMENT_FR).not.toMatch(/\bsera\b|arrivera/i);
    expect(CONFIDENTIALITY_STATEMENT_FR).not.toMatch(/supprim/i);
  });

  it("carries no end-to-end wording and no promise", () => {
    expect(CONFIDENTIALITY_STATEMENT_FR).not.toMatch(FORBIDDEN_WORDING);
    expect(CONFIDENTIALITY_STATEMENT_FR).not.toMatch(
      /garanti|inviolable|sans risque/i,
    );
  });
});

// The two sections of phase 5 (UI-SPEC P30), exact text after fr(), {MESSAGE_TTL} = fmtDuration.
const ttl = fmtDuration(MESSAGE_TTL_MS);
const CONSERVATION_TITLE = "Durée de conservation et rappel";
const SUIVI_TITLE = "Suivi des envois et contacts";
const CONSERVATION = [
  `Chaque message reste lisible ${ttl} après son envoi. Passé ce délai, il ne peut plus être ouvert, ni sur le web ni dans Claude, et son contenu chiffré est effacé dans l'heure qui suit.`,
  "Un message refusé est effacé de la même façon dans l'heure qui suit le refus. Un message rappelé par son expéditeur est effacé immédiatement.",
  "L'expéditeur peut rappeler un message tant que le destinataire ne l'a pas transmis à son Claude. Un message déjà transmis ne peut plus être rappelé : ce que Claude a reçu ne peut pas lui être retiré.",
  "L'effacement ne s'étend pas aux copies : un texte déjà affiché sur le web, copié, téléchargé ou transmis à Claude reste là où il se trouve.",
  "Ce que nous gardons : pour chaque message, les comptes de l'expéditeur et du destinataire, les dates, la taille, l'état et l'empreinte SHA-256, pour que chacun puisse suivre ses envois et ses réceptions. Ces informations ne contiennent rien du texte.",
];
const SUIVI = [
  "L'expéditeur d'un message voit s'il a été livré, accepté ou refusé, et quand il a été transmis au Claude du destinataire, avec les dates. Il ne voit pas si le texte a été lu en entier.",
  "Vous pouvez supprimer ou bloquer un contact à tout moment depuis « Contacts ». Un contact supprimé ou bloqué ne peut plus vous envoyer de message, et vous ne pouvez pas accepter l'invitation d'un contact bloqué. Dans les deux cas, ses messages qui attendaient encore votre décision sont fermés et leur texte est effacé.",
  "Nous ne prévenons pas la personne concernée. Juste après une suppression ou un blocage, elle voit la même chose dans les deux cas : vous ne figurez plus dans ses contacts, et ses messages que vous n'aviez pas encore acceptés apparaissent comme expirés. Ensuite, si elle vous invite à nouveau, son invitation reste sans réponse après un blocage ; après une suppression, elle peut recevoir une réponse ou rester sans réponse. Une réponse lui montre donc qu'elle n'était pas bloquée ; un silence ne lui apprend rien.",
  "Le rappel, la suppression et le blocage se font uniquement sur les pages web de ce service : aucun outil de votre Claude ne peut les déclencher. Les messages que vous avez envoyés avant une suppression ou un blocage restent chez la personne concernée, qui peut encore les accepter ou les refuser ; pour les retirer, rappelez-les tant qu'ils ne sont pas transmis à son Claude.",
];

// The notice of the invited person (UI-SPEC « /securite new section », D69, plan 06-06), exact text
// after fr(). The four values come from configuration: the test environment opens invitations.
const INVITATIONS_TITLE = "Si quelqu'un vous a invité(e)";
const INVITE_TTL = fmtDuration(INVITE_LIMITS.linkTtlMs);
const INVITE_DELETE_AFTER = fmtDuration(
  INVITE_LIMITS.linkTtlMs + INVITE_LIMITS.purgeGraceMs,
);
const INVITATIONS = [
  `Un utilisateur de ${env.PRODUCT_NAME} peut vous envoyer un message avant que vous ayez un compte. Il nous donne alors votre adresse e-mail et vous transmet lui-même un lien. Nous ne vous écrivons pas pour cela.`,
  `Responsable du traitement : ${env.LEGAL_RESPONSABLE}. Contact pour vos données : ${env.LEGAL_CONTACT_RGPD}.`,
  "Ce que nous gardons avant que vous agissiez : une empreinte de votre adresse (pas l'adresse elle-même), une version masquée visible par l'expéditeur seul (première lettre et domaine), et le message, chiffré. Le but : vous transmettre le message de l'expéditeur, vérifier qu'il vous est destiné et empêcher les abus. Base légale : notre intérêt légitime et celui de l'expéditeur à vous transmettre ce message.",
  `Si vous ne faites rien, l'invitation expire après ${INVITE_TTL} et ces données sont effacées au plus tard ${INVITE_DELETE_AFTER} après l'envoi.`,
  "Quand vous indiquez votre adresse et demandez un code, nous vous envoyons ce code par notre prestataire d'e-mail. Si vous le saisissez, votre compte est créé. Si vous acceptez l'invitation, l'expéditeur voit votre adresse et le nom que vous avez choisi, puis confirme le contact.",
  `Vous pouvez refuser une invitation depuis la page du lien sans créer de compte. Pour ne plus recevoir aucune invitation, vous pouvez le demander après avoir prouvé votre adresse, ou en écrivant à ${env.LEGAL_CONTACT_RGPD} ; nous gardons alors une empreinte de votre adresse pour respecter ce choix, jusqu'à ce que vous nous demandiez le contraire. Vous pouvez aussi exercer vos droits d'accès, d'effacement et d'opposition auprès de ${env.LEGAL_CONTACT_RGPD}, et adresser une réclamation à la CNIL.`,
  "Ces données sont hébergées dans l'Union européenne.",
];

// The section « Skills reçues » (plan 09-10, SKILL-01, decision S23), exact text after fr(). The
// validity of a message comes from the constant; the product name from configuration. Every
// sentence describes a mechanism the deployment delivers (phase 9) in the present tense.
// How long one held request stays confirmable: the runtime constant, never a literal (security
// review, finding LOW of 2026-12-02: the rule has no time limit, a request has one).
const PENDING_TTL = fmtDuration(PENDING_TTL_MS);
const SKILLS_TITLE = "Skills reçues";
const SKILLS_LEAD_RISKS = "Ce que ces règles ne couvrent pas, pour une skill :";
const SKILLS = [
  `Une skill est un fichier d'instructions, SKILL.md, que votre Claude peut suivre dans vos conversations sans vous redemander. Un contact confirmé peut vous en envoyer une ; ${env.PRODUCT_NAME} ne l'installe jamais à votre place.`,
  `Avant toute installation, vous lisez le texte de la skill tel qu'il est écrit, en texte brut, sur une page web de ce service, avec l'adresse e-mail vérifiée de l'expéditeur et l'empreinte du fichier. ${env.PRODUCT_NAME} n'affiche pas la skill mise en forme et n'exécute rien de ce qu'elle contient. Avant l'installation, votre Claude ne voit que des informations produites par le service (l'adresse e-mail vérifiée de l'expéditeur, la date et la taille) et le nom que l'expéditeur a lui-même choisi, présenté comme non vérifié, jamais le texte de la skill. Aucun outil du service ne permet d'installer, d'activer ou d'accepter une skill : vous l'installez vous-même sur le web, puis vous importez le fichier .zip dans votre Claude.`,
  `Chaque envoi d'une skill est confirmé par son expéditeur sur une page web avant de partir : il y voit le texte exact et l'empreinte SHA-256 du fichier, calculée par ${env.PRODUCT_NAME}.`,
  `Tant qu'une skill reçue est installée sur votre compte, chaque envoi demandé par votre Claude (brief, réponse, invitation, skill) est retenu : il ne part que si vous le confirmez sur une page web de ce service dans les ${PENDING_TTL} qui suivent la demande ; passé ce délai, la demande expire sans rien envoyer. Cette règle s'applique à toute heure, sans limite de durée. Aucun outil du service ne peut donner cette confirmation. Cette règle prend fin quand vous avez marqué chaque skill reçue comme retirée de votre Claude, sur la page de la skill ; le retrait par l'expéditeur ne la lève pas.`,
  `Quand vous installez une skill, nous gardons une copie chiffrée de son texte, avec une clé propre, pour que vous puissiez télécharger de nouveau le fichier .zip et comparer une nouvelle version, même après les ${ttl} de validité du message. Cette copie est effacée, avec le message d'origine de la skill, quand vous marquez la skill comme retirée de votre Claude ou quand vous installez une version qui la remplace. Elle disparaît aussi avec votre compte s'il est supprimé.`,
  "L'expéditeur peut retirer une skill qu'il a envoyée, même installée ou lue. Son message est alors effacé chez nous immédiatement. Si vous l'aviez installée, vous recevez un e-mail qui ne contient que son adresse e-mail vérifiée, la date d'envoi et un lien vers la page de la skill. Nous gardons votre copie jusqu'à ce que vous la marquiez retirée de votre Claude, pour vous montrer laquelle désactiver ; le téléchargement du fichier est alors coupé.",
  SKILLS_LEAD_RISKS,
  `Une skill peut rester active dans votre Claude après son retrait chez nous : ${env.PRODUCT_NAME} ne peut pas retirer une skill de votre Claude, ni de ses copies en cache. Seule sa désactivation par vous, dans Claude, l'arrête.`,
  `Une skill peut faire agir votre Claude par vos autres connecteurs, par exemple une messagerie, des documents ou un navigateur. ${env.PRODUCT_NAME} ne contrôle que son propre canal.`,
  `L'analyse automatique repère des motifs courants (liens, commandes de téléchargement ou d'exécution, secrets, formules de dissimulation, caractères invisibles) et les signale sur la page. Elle ne prouve rien : une skill sans signalement peut être dangereuse, et ${env.PRODUCT_NAME} n'indique jamais qu'une skill est fiable.`,
  `Dans Claude Code, en mode automatique, une skill peut se charger sans vous demander. Dans cette version, ${env.PRODUCT_NAME} ne sert aucune skill à votre Claude : c'est vous qui importez le fichier, et une skill installée ne peut être relue par votre Claude que comme un message reçu, présentée comme une donnée. Nous ne pouvons pas imposer à votre Claude Code de vous demander son accord.`,
  `L'intégrité est attestée par ${env.PRODUCT_NAME}, elle n'est pas signée par l'expéditeur : l'empreinte SHA-256 est calculée par le service, et le même fichier se retrouve dans le .zip. Une signature de l'expéditeur n'existe pas encore.`,
];

// The section « Versions, listes, actions et lecture unique » (plan 10-12, decision G32), exact text
// after fr(). Every sentence describes a mechanism phase 10 delivers, in the present tense, or a limit
// it cannot remove: the erasure of earlier versions at the recipient's acceptance, the lists that no
// tool returns to Claude and no member sees, the progress shown only under a consent that can be
// withdrawn, and read-once with what it does not cover (a screenshot, a copy, Claude's own
// conversation, an answer that never arrived).
const BRIEF_COMFORT_TITLE = "Versions, listes, actions et lecture unique";
const BRIEF_COMFORT_LEAD_LIMITS = "Ce que la lecture unique ne couvre pas :";
const BRIEF_COMFORT = [
  "Un expéditeur peut remplacer un brief par une nouvelle version, l'envoyer à une liste de ses contacts, y joindre des actions à suivre ou le marquer à lecture unique. La nouvelle version, les actions et la lecture unique s'affichent sur la page de décision avant que vous acceptiez le message.",
  `Quand vous acceptez une nouvelle version d'un brief, le texte des versions précédentes est effacé de ${env.PRODUCT_NAME}, avec leurs clés, et votre Claude ne lit plus que la dernière version. Un expéditeur qui envoie une version n'efface rien : seule votre acceptation efface. Dès que vous l'avez acceptée, une nouvelle version ne peut plus être rappelée par son expéditeur, même si votre Claude ne l'a pas encore lue. Un texte déjà affiché, copié, téléchargé ou lu par votre Claude reste là où il se trouve.`,
  "Une liste d'envoi regroupe des contacts confirmés de l'expéditeur et se gère sur le web. Un brief envoyé à une liste part en un message séparé par membre : aucun membre ne voit les autres membres ni le nom de la liste. Chaque envoi à une liste est confirmé par l'expéditeur sur une page web qui montre l'adresse vérifiée de chaque destinataire, même sans lecture préalable ; aucun outil du service ne peut donner cette confirmation.",
  "Aucun outil du service ne renvoie à votre Claude le nom d'une liste ni la liste de ses membres : il désigne la liste par le nom que vous lui avez donné, et le service lui répond par un nombre de membres et un lien de confirmation. Une fois envoyés, les messages figurent dans le suivi de vos envois comme les autres, avec la mention « Envoyé via une liste ».",
  `Un brief peut contenir jusqu'à ${ACTION_LIMITS.items.max} actions à suivre. Le destinataire les coche sur le web ; votre Claude ne peut ni les cocher ni partager l'avancement. L'expéditeur ne voit l'avancement que si le destinataire a choisi de le partager, et ce choix se retire à tout moment sur la page du message, même après la fermeture du brief : l'expéditeur ne voit alors plus rien de l'avancement, pas même un nombre. Il n'en voit plus rien non plus quand le brief est rappelé, expire ou est remplacé par une version acceptée. Même sans partage, les cases cochées sont enregistrées dans le compte du destinataire, sans le texte des actions.`,
  `Un brief à lecture unique est effacé de ${env.PRODUCT_NAME} dès sa première lecture, sur le web ou par votre Claude : ni le destinataire ni l'expéditeur ne peuvent le rouvrir. Une fois le brief envoyé, la page de suivi de l'expéditeur n'affiche jamais son texte, ni avant ni après sa lecture. Tant qu'il n'est pas lu, l'expéditeur peut le rappeler et il expire comme un autre message.`,
  BRIEF_COMFORT_LEAD_LIMITS,
  `Ce qui a été lu reste là où il a été affiché : une capture d'écran, un texte copié ou la conversation de votre Claude gardent ce qui a été lu. ${env.PRODUCT_NAME} n'efface que sa propre copie.`,
  "Une réponse perdue ne peut pas être relue : si la page se ferme, si la connexion coupe ou si la conversation de votre Claude s'interrompt après la lecture, le texte est déjà effacé et personne ne peut le relire. Choisissez le moment de la lecture.",
];

// The section « Avec ChatGPT ou Le Chat » (plan 11-07, decisions G14 and F12, UI-SPEC D178), exact
// text after fr(): the protections live on the server and are the same for every assistant, the
// assistant's own approval prompt is one more layer the person may weaken, what the assistant does
// with a read brief is its editor's matter, and the two assistants that are not supported with the
// reason in one sentence each. The link text is a separate node of the section.
const OTHER_ASSISTANTS_TITLE = "Avec ChatGPT ou Le Chat";
const OTHER_ASSISTANTS_LINK = "Guides des autres assistants";
const OTHER_ASSISTANTS = [
  `${env.PRODUCT_NAME} marche aussi avec ChatGPT (plans Business, Enterprise et Edu) et avec Le Chat de Mistral. Les règles de cette page sont appliquées par le serveur de ${env.PRODUCT_NAME} et sont les mêmes quel que soit l'assistant : vous acceptez chaque message ici avant qu'il soit lu, l'assistant le reçoit encadré comme contenu non vérifié, et après une lecture tout envoi attend votre confirmation sur ce site.`,
  `Chaque assistant demande aussi votre accord avant d'utiliser un outil. C'est une protection de plus, que vous pouvez affaiblir dans ses réglages ; celles de ${env.PRODUCT_NAME} ne dépendent pas de ces réglages.`,
  "Ce que l'assistant fait d'un brief après l'avoir lu (mémoire, autres connecteurs, conservation) relève d'OpenAI ou de Mistral AI, comme pour Claude il relève d'Anthropic.",
  "Microsoft Copilot et Google Gemini ne sont pas pris en charge : le premier n'accepte un connecteur que par l'administrateur d'une organisation Microsoft 365, le second réserve ses applications personnalisées aux États-Unis et à l'anglais.",
];

// A text node as nodesOf reads it: the product name replaced.
function masked(text: string): string {
  return text.replaceAll(env.PRODUCT_NAME, "{PRODUCT_NAME}");
}

// The h2 sequence of the page, in order (phase 5 inserts the two new sections after #limites,
// phase 6 the notice of the invited person after them while invitations are open).
const H2_SEQUENCE = [
  "Où en est le service",
  "Notre promesse",
  "Ce que le service verra",
  "Ce que nous ne faisons pas",
  "Quand votre Claude lit un message reçu",
  "Ce que ces règles ne garantissent pas",
  CONSERVATION_TITLE,
  SUIVI_TITLE,
  INVITATIONS_TITLE,
  SKILLS_TITLE,
  BRIEF_COMFORT_TITLE,
  OTHER_ASSISTANTS_TITLE,
  "Où sont vos données",
  "Notifications du navigateur",
  "Qui sommes-nous",
];

// The text nodes of the article, with the product name replaced, like the committed snapshot.
function nodesOf(html: string): string[] {
  const article =
    /<article class="prose">([\s\S]*?)<\/article>/.exec(html)?.[1] ?? "";
  return article
    .split(/<[^>]*>/)
    .map(decodeEntities)
    .filter((node) => node.trim() !== "")
    .map((node) => node.replaceAll(env.PRODUCT_NAME, "{PRODUCT_NAME}"));
}

// The part of the page from one h2 to another.
function sectionsHtml(html: string, first: string, after: string): string {
  // hono/jsx writes an apostrophe as &#39;.
  const start = html.indexOf(`>${first.replaceAll("'", "&#39;")}</h2>`);
  const end = html.indexOf(`>${after.replaceAll("'", "&#39;")}</h2>`);
  return html.slice(start, end);
}

describe.each(["/securite", "/security"])("GET %s", (path) => {
  it("serves the confidentiality page as HTML, same URL, no redirect", async () => {
    const { response } = await getPage(path);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(
      "text/html; charset=utf-8",
    );
  });

  it("quotes the single statement verbatim and says what exists today", async () => {
    const { response, text } = await getPage(path);
    expect(response.status).toBe(200);
    expect(text).toContain(CONFIDENTIALITY_STATEMENT_FR);
    expect(text).toContain(
      "depuis votre Claude, vous pouvez envoyer un brief à un contact confirmé, qui l'accepte ou le refuse, puis le lit sur le web.",
    );
    expect(text).toContain("n'est pas affilié à Anthropic");
    expect(text).toContain("Union européenne");
    expect(text).toContain("aucune adresse e-mail");
    expect(text).toContain("(Workers Logs) est désactivée");
    expect(text).toContain(env.PRODUCT_NAME);
  });

  it("states the honest limit: the server can decrypt a message and does so only to show it", async () => {
    const { text } = await getPage(path);
    expect(text).toContain(
      "Le serveur détient la clé qui protège ces clés : il peut donc déchiffrer un message, et ne le fait que pour l'afficher à son destinataire.",
    );
    expect(text).toContain(
      "le serveur le déchiffre en mémoire pour l'afficher",
    );
    expect(text).toContain("Messages : stockés chiffrés dans la base");
    expect(text).toContain("empreinte SHA-256");
  });

  it("makes no phase-3 claim that nothing is stored or that Claude reads freely", async () => {
    const { text } = await getPage(path);
    for (const phrase of [
      "ne stocke encore aucun message",
      "lit vos messages",
      "lit le message",
    ]) {
      expect(text).not.toContain(phrase);
    }
  });

  it("uses the erasure and deletion words only in the two phase-5 sections and the statement card", async () => {
    const { html } = await getPage(path);
    const rest = html
      .replace(
        /<section><h2 id="conservation">[\s\S]*?(?=<section><h2>Où sont vos données<\/h2>)/,
        "",
      )
      .replace(/<section><h2>Notre promesse<\/h2>[\s\S]*?<\/section>/, "");
    expect(rest.length).toBeLessThan(html.length);
    expect(flatten(decodeEntities(rest))).not.toMatch(/supprimé|effacé/);
    // They do appear where phase 5 delivers them.
    const inside = flatten(
      decodeEntities(
        sectionsHtml(html, CONSERVATION_TITLE, "Où sont vos données"),
      ),
    );
    expect(inside).toMatch(/effacé/);
    expect(inside).toMatch(/supprimé/);
  });

  it("places the two phase-5 sections right after #limites and before « Où sont vos données », with the phase-4 sequence around them", async () => {
    const { html } = await getPage(path);
    const titles = [...html.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map((match) =>
      decodeEntities(match[1] ?? ""),
    );
    expect(titles).toEqual(H2_SEQUENCE);
    expect(html).toContain(
      '<h2 id="conservation">Durée de conservation et rappel</h2>',
    );
    expect(html.split('id="conservation"')).toHaveLength(2);
    expect(html.indexOf('id="limites"')).toBeLessThan(
      html.indexOf('id="conservation"'),
    );
    expect(html.indexOf("<h2>Où sont vos données</h2>")).toBeLessThan(
      html.indexOf('id="notifications"'),
    );
  });

  it("carries the five retention paragraphs and the four follow-up paragraphs, exact, with the duration from the constant", async () => {
    const { html, text } = await getPage(path);
    const conservation = flatten(
      decodeEntities(sectionsHtml(html, CONSERVATION_TITLE, SUIVI_TITLE)),
    );
    const suivi = flatten(
      decodeEntities(sectionsHtml(html, SUIVI_TITLE, INVITATIONS_TITLE)),
    );
    const paragraphs = (section: string) =>
      [...section.matchAll(/<p>(.*?)<\/p>/gs)].map((match) => match[1]);
    expect(paragraphs(conservation)).toEqual(CONSERVATION);
    expect(paragraphs(suivi)).toEqual(SUIVI);
    expect(ttl).toBe("30 jours");
    // fr() ran: a no-break space before the colon and inside the guillemets.
    expect(text).toContain("rappelé\u00a0: ce que Claude");
    expect(text).toContain("depuis «\u00a0Contacts\u00a0».");
  });

  it("computes the duration from the constant and never writes it in the source", () => {
    expect(securiteSource).not.toContain("30 jours");
    expect(securiteSource).toContain("fmtDuration(MESSAGE_TTL_MS)");
    expect(securiteSource).toContain("Phase 5 delivers");
  });

  it("keeps every other text node of the page equal to its phase-4 value", async () => {
    const { html } = await getPage(path);
    const added = new Set<string>([
      CONSERVATION_TITLE,
      SUIVI_TITLE,
      INVITATIONS_TITLE,
      SKILLS_TITLE,
      BRIEF_COMFORT_TITLE,
      OTHER_ASSISTANTS_TITLE,
      OTHER_ASSISTANTS_LINK,
      ...CONSERVATION,
      ...SUIVI,
      ...INVITATIONS.map(flatten).map(masked),
      ...SKILLS.map(flatten).map(masked),
      ...BRIEF_COMFORT.map(flatten).map(masked),
      ...OTHER_ASSISTANTS.map(flatten).map(masked),
    ]);
    const actual = nodesOf(html).filter(
      (node) =>
        !added.has(flatten(node)) &&
        !node.startsWith("Chaque message est chiffré"),
    );
    const before = (phase4Snapshot as string[]).filter(
      (node) => !node.startsWith("Chaque message est chiffré"),
    );
    expect(actual).toEqual(before);
  });

  it("keeps the new sections free of end-to-end wording, promises and the words the honesty rules forbid", async () => {
    const { html } = await getPage(path);
    const added = flatten(
      decodeEntities(
        sectionsHtml(html, CONSERVATION_TITLE, "Où sont vos données"),
      ),
    );
    expect(added.length).toBeGreaterThan(1500);
    expect(added).not.toMatch(FORBIDDEN_WORDING);
    expect(added).not.toMatch(
      /inviolable|sans risque|infaillible|garanti|à l'abri|a été prévenu|annule/i,
    );
    expect(added).not.toMatch(/\bsera\b|\bseront\b/);
  });

  it("states in the present tense what phase 4 delivers, between « Ce que nous ne faisons pas » and « Où sont vos données »", async () => {
    const { html, text, flat } = await getPage(path);
    const window = fmtDuration(TAINT_TTL_MS);
    const order = [
      "<h2>Ce que nous ne faisons pas</h2>",
      "<h2>Quand votre Claude lit un message reçu</h2>",
      '<h2 id="limites">Ce que ces règles ne garantissent pas</h2>',
      "<h2>Où sont vos données</h2>",
    ].map((heading) => html.indexOf(heading));
    expect(order.every((index) => index > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    for (const sentence of [
      "Votre Claude ne peut lire un message reçu qu'après que vous l'avez accepté vous-même, sur une page web de ce service. Aucun outil du service ne permet d'accepter un message. Avant l'acceptation, votre Claude ne voit que des informations produites par le service (l'adresse e-mail vérifiée de l'expéditeur, la date et la taille), et le nom que l'expéditeur a lui-même choisi, présenté comme non vérifié, filtré et limité en longueur.",
      "Quand votre Claude lit un message accepté, le texte lui arrive présenté comme écrit par quelqu'un d'autre, entre des repères choisis au hasard à chaque lecture. Nous retirons d'abord les caractères invisibles et nous neutralisons les images et les liens écrits en Markdown.",
      `Après chaque lecture d'un message, tout envoi demandé par votre Claude reste en attente pendant ${window} : il ne part que si vous le confirmez sur une page web de ce service, où vous voyez le destinataire et le texte exact. Aucun outil du service ne peut donner cette confirmation.`,
      "Les envois sont aussi plafonnés par compte, par heure, par jour et par destinataire. Au-delà, l'envoi est refusé et rien ne part.",
      "Ces règles réduisent le risque qu'un message cherche à diriger votre Claude ; elles ne le suppriment pas. Nous ne pouvons pas promettre qu'un texte reçu n'influencera jamais votre Claude.",
      `La confirmation s'applique pendant ${window} après la dernière lecture. Si une même conversation se poursuit plus longtemps, les envois suivants ne demandent plus de confirmation.`,
      "Si un agent pilote votre navigateur à votre place, il peut ouvrir la page de confirmation et la valider. Cette page est la meilleure protection que nous offrons aujourd'hui ; ce n'est pas une garantie absolue.",
      "Ces règles ne concernent que ce service. Elles ne contrôlent pas ce que votre Claude fait avec vos autres connecteurs, par exemple une messagerie, des documents ou un navigateur.",
    ]) {
      expect(flat).toContain(sentence);
    }
    // fr() ran on the new paragraphs: a no-break space before the colon and inside guillemets.
    expect(text).toContain(`pendant ${window}\u00a0:`);
  });

  it("computes the window from the constant and never writes a literal duration", async () => {
    const { flat } = await getPage(path);
    expect(flat).toContain(`pendant ${fmtDuration(TAINT_TTL_MS)} :`);
    // The source holds no literal « 2 heures »: if the constant changes, the page follows.
    expect(securiteSource).not.toContain("2 heures");
    expect(securiteSource).toContain("fmtDuration(TAINT_TTL_MS)");
  });

  it("keeps every phase-3 sentence of the page unchanged", async () => {
    const { text } = await getPage(path);
    for (const sentence of [
      "Nous ne journalisons que des métadonnées techniques, jamais de contenu.",
      "Aucune publicité n'apparaît dans les résultats de nos outils. Aucun outil du service ne lit l'historique de vos conversations.",
      "Aucune action ne sera jamais déclenchée automatiquement à l'arrivée d'un message.",
      "Base de données et stockage de fichiers : créés dans la juridiction Union européenne de l'hébergeur.",
      "Contact : le porteur du projet, dont l'adresse est communiquée aux testeurs invités.",
    ]) {
      expect(text).toContain(sentence);
    }
  });

  it("makes no promise of injection-proofing in the new sections", async () => {
    const { html } = await getPage(path);
    const start = html.indexOf(
      "<h2>Quand votre Claude lit un message reçu</h2>",
    );
    // The phase-4 regexes keep their phase-4 scope: the notice of the invited person has its own
    // forbidden-wording test below (« empêcher les abus » is the legal purpose, not a promise).
    const end = html.indexOf('<h2 id="invitations">');
    expect(end).toBeGreaterThan(start);
    const added = flatten(decodeEntities(html.slice(start, end)));
    expect(added.length).toBeGreaterThan(500);
    expect(added).not.toMatch(FORBIDDEN_WORDING);
    expect(added).not.toMatch(
      /inviolable|sans risque|protégé contre|infaillible|à l'abri|\b(?:est|sont|soit|soient)\s+garanti|\ba compris\b|\ba bien lu\b|empêche/i,
    );
  });

  it("states in the present tense what the browser notifications store and who sees them, after « Où sont vos données » and before « Qui sommes-nous »", async () => {
    const { html, text, flat } = await getPage(path);
    const order = [
      "<h2>Où sont vos données</h2>",
      '<h2 id="notifications">Notifications du navigateur</h2>',
      "<h2>Qui sommes-nous</h2>",
    ].map((heading) => html.indexOf(heading));
    expect(order.every((index) => index > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html.split('id="notifications"')).toHaveLength(2);
    for (const sentence of [
      "Si vous activez les notifications de votre navigateur sur la page Notifications, nous enregistrons l'adresse d'abonnement que votre navigateur nous fournit et ses clés, dans la même base de données, dans l'Union européenne. Nous les effaçons quand vous désactivez les notifications, quand votre navigateur les refuse, après des échecs répétés, ou avec votre compte.",
      "Chaque notification passe par le service de notification de l'éditeur de votre navigateur : Google pour Chrome et la plupart des navigateurs basés sur Chromium, Mozilla pour Firefox, Apple pour Safari, Microsoft pour Edge sous Windows. Ce service peut se trouver hors de l'Union européenne. Il voit qu'une notification vous est envoyée et à quel moment ; son contenu est chiffré pour votre navigateur, et ce service ne peut pas le lire.",
      "Une notification contient seulement l'adresse e-mail vérifiée de l'expéditeur. Elle ne contient jamais le titre ni le texte du message, ni le nom choisi par l'expéditeur. Les notifications sont facultatives : l'e-mail d'arrivée reste envoyé.",
    ]) {
      expect(flat).toContain(sentence);
    }
    // fr() ran on the new paragraphs: a no-break space before the colon.
    expect(text).toContain("votre navigateur : Google");
    // The legal-review marker is a code comment, never rendered.
    expect(text).not.toContain("À VALIDER PAR UN JURISTE");
  });

  it("keeps the new section free of end-to-end wording and of any promise", async () => {
    const { html } = await getPage(path);
    const start = html.indexOf('<h2 id="notifications">');
    const end = html.indexOf("<h2>Qui sommes-nous</h2>");
    const added = flatten(decodeEntities(html.slice(start, end)));
    expect(added.length).toBeGreaterThan(500);
    expect(added).not.toMatch(FORBIDDEN_WORDING);
    expect(added).not.toMatch(/garanti|inviolable|sans risque|infaillible/i);
    // The section states no delay figure.
    expect(added).not.toMatch(/minute|seconde|instantan|temps réel|immédiat/i);
  });

  it("never says push, abonnement (outside « adresse d'abonnement ») or service worker in the new section", async () => {
    const { html } = await getPage(path);
    const start = html.indexOf('<h2 id="notifications">');
    const end = html.indexOf("<h2>Qui sommes-nous</h2>");
    const added = flatten(decodeEntities(html.slice(start, end)));
    expect(added).not.toMatch(/\bpush\b|service worker/i);
    expect(added.replaceAll("adresse d'abonnement", "")).not.toMatch(
      /abonnement/i,
    );
  });

  it("keeps the tense rule header comment up to date", () => {
    expect(securiteSource).toContain("Phase 04.1 delivers");
    expect(securiteSource).toContain("À VALIDER PAR UN JURISTE");
  });

  it("links the confirmation page to the limits section: the anchor exists once", async () => {
    const { html } = await getPage(path);
    expect(html.split('id="limites"')).toHaveLength(2);
  });

  it("never uses end-to-end wording anywhere on the page", async () => {
    const { response, html, text } = await getPage(path);
    expect(response.status).toBe(200);
    expect(html).not.toMatch(FORBIDDEN_WORDING);
    expect(text).not.toMatch(FORBIDDEN_WORDING);
  });

  it("carries the locked-down security headers", async () => {
    const { response } = await getPage(path);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toContain(
      "default-src 'none'",
    );
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });
});

describe("GET /", () => {
  it("redirects to the install guide, which links to the security page", async () => {
    const response = await SELF.fetch(`${BASE}/`, { redirect: "manual" });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/installer");
    const guide = await getPage("/installer");
    expect(guide.html).toContain(
      '<a href="/securite">Sécurité et confidentialité</a>',
    );
  });
});

describe("brand safety", () => {
  const BRAND = /claude|anthropic/i;

  it("keeps the product name, the MCP server title and resource_name free of third-party marks", async () => {
    expect(env.PRODUCT_NAME).not.toMatch(BRAND);

    const metadata = await getJson("/.well-known/oauth-protected-resource/mcp");
    expect(metadata.status).toBe(200);
    expect(String(metadata.json.resource_name)).not.toMatch(BRAND);

    const session = await connectAndGetToken();
    const init = await mcpRpc(session.accessToken, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "claude-ai", version: "0.1.0" },
      },
    });
    expect(init.status).toBe(200);
    const serverInfo = init.body?.result?.serverInfo;
    expect(String(serverInfo?.title)).not.toMatch(BRAND);
    expect(String(serverInfo?.name)).not.toMatch(BRAND);
  });
});

// The notice of the invited person (plan 06-06, UI-SPEC D69; ends where the phase-9 section starts): rendered only while invitations are
// open, with the controller and the contact taken from configuration.
describe.each(["/securite", "/security"])(
  "the invitees' notice on %s",
  (path) => {
    it("is an h2 with the id invitations, after the phase-5 sections and before « Où sont vos données »", async () => {
      const { html } = await getPage(path);
      expect(html).toContain(
        `<h2 id="invitations">Si quelqu&#39;un vous a invité(e)</h2>`,
      );
      expect(html.split('id="invitations"')).toHaveLength(2);
      const order = [
        `<h2>${SUIVI_TITLE}</h2>`,
        '<h2 id="invitations">',
        "<h2>Où sont vos données</h2>",
      ].map((heading) => html.indexOf(heading));
      expect(order.every((index) => index > -1)).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
    });

    it("carries the seven paragraphs exact, with the controller, the contact and the two durations from configuration", async () => {
      const { html, text } = await getPage(path);
      const section = flatten(
        decodeEntities(sectionsHtml(html, INVITATIONS_TITLE, SKILLS_TITLE)),
      );
      const paragraphs = [...section.matchAll(/<p>(.*?)<\/p>/gs)].map(
        (match) => match[1],
      );
      expect(paragraphs).toEqual(INVITATIONS.map(flatten));
      expect(paragraphs[1]).toContain(env.LEGAL_RESPONSABLE);
      expect(paragraphs[1]).toContain(env.LEGAL_CONTACT_RGPD);
      expect(INVITE_TTL).toBe("14 jours");
      expect(INVITE_DELETE_AFTER).toBe("21 jours");
      expect(paragraphs[3]).toContain("14 jours");
      expect(paragraphs[3]).toContain("21 jours");
      // fr() ran: a no-break space before the colon.
      expect(text).toContain("Responsable du traitement\u00a0: ");
      // No placeholder is left in the rendered section, and the legal marker is never rendered.
      expect(section).not.toContain("{");
      expect(section).not.toContain("}");
      expect(text).not.toContain("À VALIDER PAR UN JURISTE");
    });

    it("keeps end-to-end wording, promises and any claim that the service writes to the invitee out of the notice", async () => {
      const { html } = await getPage(path);
      const section = flatten(
        decodeEntities(sectionsHtml(html, INVITATIONS_TITLE, SKILLS_TITLE)),
      );
      expect(section.length).toBeGreaterThan(1200);
      expect(section).not.toMatch(FORBIDDEN_WORDING);
      expect(section).not.toMatch(
        /inviolable|sans risque|infaillible|garanti|à l'abri/i,
      );
      expect(section).not.toMatch(
        /nous vous écrirons|nous vous enverrons|nous vous contacterons/i,
      );
      expect(section).toContain("Nous ne vous écrivons pas pour cela.");
    });
  },
);

describe("the invitees' notice when invitations are closed", () => {
  async function render(overrides: Partial<Env>) {
    const response = await renderSecuritePage({ ...env, ...overrides });
    const html = await response.text();
    return { html, flat: flatten(decodeEntities(html)) };
  }

  it("is absent with the flag off, whatever the legal values", async () => {
    const { html, flat } = await render({ INVITATIONS_ENABLED: "false" });
    expect(html.includes('id="invitations"')).toBe(false);
    expect(flat.includes("invité(e)")).toBe(false);
    expect(flat.includes(INVITATIONS_TITLE)).toBe(false);
  });

  it("is absent while a legal value is empty or left as a placeholder", async () => {
    for (const overrides of [
      { LEGAL_RESPONSABLE: "" },
      { LEGAL_CONTACT_RGPD: "" },
      { LEGAL_CONTACT_RGPD: "{CONTACT_RGPD}" },
    ]) {
      const { html } = await render(overrides);
      expect(html.includes('id="invitations"')).toBe(false);
    }
  });

  it("leaves every other text node of the page equal to the open page minus the notice", async () => {
    const open = await render({});
    const closed = await render({ INVITATIONS_ENABLED: "false" });
    const notice = new Set<string>([
      INVITATIONS_TITLE,
      ...INVITATIONS.map(flatten).map(masked),
    ]);
    const withoutNotice = nodesOf(open.html).filter(
      (node) => !notice.has(flatten(node)),
    );
    expect(nodesOf(closed.html)).toEqual(withoutNotice);
    const titles = [...closed.html.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map(
      (match) => decodeEntities(match[1] ?? ""),
    );
    expect(titles).toEqual(H2_SEQUENCE.filter((t) => t !== INVITATIONS_TITLE));
  });

  it("reads the values from configuration and writes no duration or legal name in the source", () => {
    expect(securiteSource).toContain("legalValues(");
    expect(securiteSource).toContain("invitationsOpen(");
    expect(securiteSource).toContain("INVITE_LIMITS");
    expect(securiteSource).not.toContain("14 jours");
    expect(securiteSource).not.toContain("21 jours");
    expect(securiteSource).toContain("Phase 6 delivers");
  });
});

// The section « Skills reçues » (plan 09-10, decision S23, threat T-09-51): what a skill is, what
// HopBrief shows and never does, the hold rule, the installed copy and its end, the withdrawal, the
// five residual risks of the research and the attestation of integrity by the server. Present tense
// only; no promise; no end-to-end wording; a skill is never called safe.
describe.each(["/securite", "/security"])(
  "the skills section on %s",
  (path) => {
    async function skillsSection(): Promise<{
      html: string;
      flat: string;
      paragraphs: string[];
    }> {
      const { html } = await getPage(path);
      const part = sectionsHtml(html, SKILLS_TITLE, BRIEF_COMFORT_TITLE);
      return {
        html,
        flat: flatten(decodeEntities(part)),
        paragraphs: [
          ...flatten(decodeEntities(part)).matchAll(/<p>(.*?)<\/p>/gs),
        ].map((match) => match[1] ?? ""),
      };
    }

    it("is an h2 with the id skills, after the invitations and before « Versions, listes, actions et lecture unique »", async () => {
      const { html } = await getPage(path);
      expect(html).toContain('<h2 id="skills">Skills reçues</h2>');
      expect(html.split('id="skills"')).toHaveLength(2);
      const order = [
        '<h2 id="invitations">',
        '<h2 id="skills">',
        `<h2 id="versions-listes-actions">${BRIEF_COMFORT_TITLE}</h2>`,
      ].map((heading) => html.indexOf(heading));
      expect(order.every((index) => index > -1)).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
    });

    it("carries the twelve paragraphs exact, with the validity from the constant", async () => {
      const { paragraphs } = await skillsSection();
      expect(paragraphs).toEqual(SKILLS);
      expect(ttl).toBe("30 jours");
      // fr() ran: no-break space before a colon.
      const { text } = await getPage(path);
      expect(text).toContain("pour une skill\u00a0:");
    });

    it("says what a skill is, what is shown before an install, and that no tool installs", async () => {
      const { flat } = await skillsSection();
      expect(flat).toContain(
        "Une skill est un fichier d'instructions, SKILL.md, que votre Claude peut suivre dans vos conversations sans vous redemander.",
      );
      expect(flat).toContain("tel qu'il est écrit, en texte brut");
      expect(flat).toContain("n'exécute rien de ce qu'elle contient");
      expect(flat).toContain("jamais le texte de la skill");
      expect(flat).toContain(
        "Aucun outil du service ne permet d'installer, d'activer ou d'accepter une skill",
      );
    });

    it("states the hold rule: the rule has no time limit while a skill is installed, each request stays confirmable for the pending validity, and a withdrawal does not lift it", async () => {
      const { flat } = await skillsSection();
      expect(flat).toContain(
        "Tant qu'une skill reçue est installée sur votre compte, chaque envoi demandé par votre Claude (brief, réponse, invitation, skill) est retenu",
      );
      expect(PENDING_TTL).toBe("30 minutes");
      expect(flat).toContain(
        `dans les ${PENDING_TTL} qui suivent la demande ; passé ce délai, la demande expire sans rien envoyer.`,
      );
      expect(flat).toContain(
        "Cette règle s'applique à toute heure, sans limite de durée.",
      );
      // The old wording said a held send waited with no time limit: false, a request expires.
      expect(flat).not.toContain("à toute heure et sans limite de durée");
      expect(securiteSource).toContain("fmtDuration(PENDING_TTL_MS)");
      expect(flat).toContain(
        "Aucun outil du service ne peut donner cette confirmation.",
      );
      expect(flat).toContain("le retrait par l'expéditeur ne la lève pas");
    });

    it("states the installed copy, its retention and its end, and what a withdrawal leaves", async () => {
      const { flat } = await skillsSection();
      expect(flat).toContain(`même après les ${ttl} de validité du message`);
      expect(flat).toContain(
        "Cette copie est effacée, avec le message d'origine de la skill, quand vous marquez la skill comme retirée de votre Claude ou quand vous installez une version qui la remplace.",
      );
      expect(flat).toContain(
        "Elle disparaît aussi avec votre compte s'il est supprimé.",
      );
      expect(flat).toContain(
        "Son message est alors effacé chez nous immédiatement.",
      );
      expect(flat).toContain(
        "Nous gardons votre copie jusqu'à ce que vous la marquiez retirée de votre Claude",
      );
    });

    it("lists the five residual risks of the research, each in its own paragraph", async () => {
      const { paragraphs } = await skillsSection();
      const at = paragraphs.indexOf(flatten(SKILLS_LEAD_RISKS));
      expect(at).toBeGreaterThan(-1);
      const risks = paragraphs.slice(at + 1);
      expect(risks).toHaveLength(5);
      expect(risks[0]).toContain(
        "Une skill peut rester active dans votre Claude après son retrait",
      );
      expect(risks[1]).toContain("par vos autres connecteurs");
      expect(risks[2]).toContain("Elle ne prouve rien");
      expect(risks[3]).toContain(
        "Dans Claude Code, en mode automatique, une skill peut se charger sans vous demander.",
      );
      expect(risks[3]).toContain("ne sert aucune skill à votre Claude");
      expect(risks[4]).toContain("L'intégrité est attestée par");
      expect(risks[4]).toContain("elle n'est pas signée par l'expéditeur");
    });

    it("never says end-to-end, never promises, never calls a skill safe, and uses no future tense", async () => {
      const { flat } = await skillsSection();
      expect(flat.length).toBeGreaterThan(2500);
      expect(flat).not.toMatch(FORBIDDEN_WORDING);
      expect(flat).not.toMatch(
        /inviolable|sans risque|infaillible|garanti|à l'abri|a été prévenu|annule|empêche|protégé contre/i,
      );
      expect(flat).not.toMatch(
        /(?<![\p{L}])(sûre?s?|sécuris\p{L}*|inoffensi\p{L}*|protég\p{L}*)(?![\p{L}])/iu,
      );
      expect(flat).not.toMatch(/\bsera\b|\bseront\b/);
    });

    it("keeps the header comment of the source up to date with phase 9", () => {
      expect(securiteSource).toContain("Phase 9 delivers");
      expect(securiteSource).not.toContain("30 jours");
      expect(securiteSource).toContain("fmtDuration(MESSAGE_TTL_MS)");
    });

    it("leaves the phase-4 snapshot of the page untouched", async () => {
      const { html } = await getPage(path);
      const added = new Set<string>([
        CONSERVATION_TITLE,
        SUIVI_TITLE,
        INVITATIONS_TITLE,
        SKILLS_TITLE,
        BRIEF_COMFORT_TITLE,
        OTHER_ASSISTANTS_TITLE,
        OTHER_ASSISTANTS_LINK,
        ...CONSERVATION,
        ...SUIVI,
        ...INVITATIONS.map(flatten).map(masked),
        ...SKILLS.map(flatten).map(masked),
        ...BRIEF_COMFORT.map(flatten).map(masked),
        ...OTHER_ASSISTANTS.map(flatten).map(masked),
      ]);
      const actual = nodesOf(html).filter(
        (node) =>
          !added.has(flatten(node)) &&
          !node.startsWith("Chaque message est chiffré"),
      );
      const before = (phase4Snapshot as string[]).filter(
        (node) => !node.startsWith("Chaque message est chiffré"),
      );
      expect(actual).toEqual(before);
    });
  },
);

// The section « Versions, listes, actions et lecture unique » (plan 10-12, decision G32, threat
// T-10-58): what the comfort features do and do not promise. Present tense only; no promise; no
// end-to-end wording; the limits of read-once are stated in their own paragraphs.
describe.each(["/securite", "/security"])(
  "the comfort section on %s",
  (path) => {
    async function comfortSection(): Promise<{
      html: string;
      flat: string;
      paragraphs: string[];
    }> {
      const { html } = await getPage(path);
      const part = sectionsHtml(
        html,
        BRIEF_COMFORT_TITLE,
        OTHER_ASSISTANTS_TITLE,
      );
      return {
        html,
        flat: flatten(decodeEntities(part)),
        paragraphs: [
          ...flatten(decodeEntities(part)).matchAll(/<p>(.*?)<\/p>/gs),
        ].map((match) => match[1] ?? ""),
      };
    }

    it("is an h2 with an id, right after « Skills reçues » and before « Avec ChatGPT ou Le Chat »", async () => {
      const { html } = await getPage(path);
      expect(html).toContain(
        `<h2 id="versions-listes-actions">${BRIEF_COMFORT_TITLE}</h2>`,
      );
      expect(html.split('id="versions-listes-actions"')).toHaveLength(2);
      const titles = [...html.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map((match) =>
        decodeEntities(match[1] ?? ""),
      );
      expect(titles[titles.indexOf(SKILLS_TITLE) + 1]).toBe(
        BRIEF_COMFORT_TITLE,
      );
      expect(titles[titles.indexOf(BRIEF_COMFORT_TITLE) + 1]).toBe(
        OTHER_ASSISTANTS_TITLE,
      );
      expect(titles[titles.indexOf(OTHER_ASSISTANTS_TITLE) + 1]).toBe(
        "Où sont vos données",
      );
    });

    it("carries the nine paragraphs exact, with the product name from configuration and the number of actions from the limit", async () => {
      const { paragraphs } = await comfortSection();
      expect(paragraphs).toEqual(BRIEF_COMFORT);
      expect(ACTION_LIMITS.items.max).toBe(10);
      // fr() ran: no-break space before a colon.
      const { text } = await getPage(path);
      expect(text).toContain("ne couvre pas\u00a0:");
    });

    it("says what an acceptance erases, who erases it and what it leaves", async () => {
      const { flat } = await comfortSection();
      expect(flat).toContain("le texte des versions précédentes est effacé de");
      expect(flat).toContain(
        "votre Claude ne lit plus que la dernière version",
      );
      expect(flat).toContain(
        "Un expéditeur qui envoie une version n'efface rien : seule votre acceptation efface.",
      );
      expect(flat).toContain(
        "Un texte déjà affiché, copié, téléchargé ou lu par votre Claude reste là où il se trouve.",
      );
    });

    it("says that no tool returns a list or its members to Claude, that every list send is confirmed on the web and that members see nothing of each other", async () => {
      const { flat } = await comfortSection();
      expect(flat).toContain(
        "Aucun outil du service ne renvoie à votre Claude le nom d'une liste ni la liste de ses membres",
      );
      expect(flat).toContain(
        "aucun membre ne voit les autres membres ni le nom de la liste",
      );
      expect(flat).toContain(
        "Chaque envoi à une liste est confirmé par l'expéditeur sur une page web qui montre l'adresse vérifiée de chaque destinataire, même sans lecture préalable",
      );
      expect(flat).toContain("avec la mention « Envoyé via une liste »");
    });

    it("says that progress is shown only with a consent that can be withdrawn, and that Claude cannot tick or share", async () => {
      const { flat } = await comfortSection();
      expect(flat).toContain(
        "votre Claude ne peut ni les cocher ni partager l'avancement",
      );
      expect(flat).toContain(
        "L'expéditeur ne voit l'avancement que si le destinataire a choisi de le partager, et ce choix se retire à tout moment sur la page du message, même après la fermeture du brief",
      );
      expect(flat).toContain("pas même un nombre");
      // Quick fix 2026-12-03 (finding 2): every closure clears what the sender sees.
      expect(flat).toContain(
        "Il n'en voit plus rien non plus quand le brief est rappelé, expire ou est remplacé par une version acceptée.",
      );
    });

    it("states read-once and its limits: a screenshot, a copy, Claude's own conversation, and an answer that is lost", async () => {
      const { paragraphs, flat } = await comfortSection();
      const at = paragraphs.indexOf(flatten(BRIEF_COMFORT_LEAD_LIMITS));
      expect(at).toBeGreaterThan(-1);
      const limits = paragraphs.slice(at + 1);
      expect(limits).toHaveLength(2);
      expect(limits[0]).toContain(
        "une capture d'écran, un texte copié ou la conversation de votre Claude gardent ce qui a été lu",
      );
      expect(limits[1]).toContain("Une réponse perdue ne peut pas être relue");
      expect(flat).toContain(
        "la page de suivi de l'expéditeur n'affiche jamais son texte, ni avant ni après sa lecture",
      );
    });

    it("never says end-to-end, never promises, never calls a feature safe, and uses no future tense", async () => {
      const { flat } = await comfortSection();
      expect(flat.length).toBeGreaterThan(1800);
      expect(flat).not.toMatch(FORBIDDEN_WORDING);
      expect(flat).not.toMatch(
        /inviolable|sans risque|infaillible|garanti|à l'abri|a été prévenu|annule|empêche|protégé contre|supprimé définitivement/i,
      );
      expect(flat).not.toMatch(
        /(?<![\p{L}])(sûre?s?|sécuris\p{L}*|inoffensi\p{L}*|protég\p{L}*)(?![\p{L}])/iu,
      );
      expect(flat).not.toMatch(/\bsera\b|\bseront\b/);
    });

    it("keeps the header comment of the source up to date with phase 10, and writes no number of actions in it", () => {
      expect(securiteSource).toContain("Phase 10 delivers");
      expect(securiteSource).toContain("ACTION_LIMITS.items.max");
    });
  },
);

// The section « Avec ChatGPT ou Le Chat » (plan 11-07, decisions G14 and F12, UI-SPEC D178, threat
// T-11-27): the protections that live on the server and hold for every assistant, the one the
// assistant adds and the person may weaken, what is left to the assistant's editor, and the two
// assistants not supported. Present tense only; no promise; no end-to-end wording.
describe.each(["/securite", "/security"])(
  "the other-assistants section on %s",
  (path) => {
    async function otherSection(): Promise<{
      html: string;
      part: string;
      flat: string;
      paragraphs: string[];
    }> {
      const { html } = await getPage(path);
      const part = sectionsHtml(
        html,
        OTHER_ASSISTANTS_TITLE,
        "Où sont vos données",
      );
      const flat = flatten(decodeEntities(part));
      return {
        html,
        part,
        flat,
        paragraphs: [...flat.matchAll(/<p>(.*?)<\/p>/gs)].map(
          (match) => match[1] ?? "",
        ),
      };
    }

    it("is an h2 with the id autres-assistants, after « Versions, listes, actions et lecture unique » and before « Où sont vos données »", async () => {
      const { html } = await getPage(path);
      expect(html).toContain(
        `<h2 id="autres-assistants">${OTHER_ASSISTANTS_TITLE}</h2>`,
      );
      expect(html.split('id="autres-assistants"')).toHaveLength(2);
      const order = [
        '<h2 id="versions-listes-actions">',
        '<h2 id="autres-assistants">',
        "<h2>Où sont vos données</h2>",
      ].map((heading) => html.indexOf(heading));
      expect(order.every((index) => index > -1)).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
    });

    it("carries the four paragraphs exact, then the link to the guides of the other assistants", async () => {
      const { paragraphs, part } = await otherSection();
      expect(paragraphs.slice(0, 4)).toEqual(OTHER_ASSISTANTS);
      expect(paragraphs).toHaveLength(5);
      expect(paragraphs[4]).toBe(
        `<a href="/assistants">${OTHER_ASSISTANTS_LINK}</a>`,
      );
      expect(part.split('href="/assistants"')).toHaveLength(2);
      // fr() ran: a no-break space before the colon.
      const { text } = await getPage(path);
      expect(text).toContain("l'assistant\u00a0: vous acceptez");
    });

    it("says the protections are the server's and the same for every assistant, and that the assistant's prompt is one more layer", async () => {
      const { flat } = await otherSection();
      expect(flat).toContain(
        "Les règles de cette page sont appliquées par le serveur de",
      );
      expect(flat).toContain("sont les mêmes quel que soit l'assistant");
      expect(flat).toContain(
        "l'assistant le reçoit encadré comme contenu non vérifié, et après une lecture tout envoi attend votre confirmation sur ce site",
      );
      expect(flat).toContain(
        "C'est une protection de plus, que vous pouvez affaiblir dans ses réglages",
      );
      expect(flat).toContain("ne dépendent pas de ces réglages");
    });

    it("leaves what the assistant does with a read brief to its editor and names the two assistants not supported with a reason each", async () => {
      const { flat } = await otherSection();
      expect(flat).toContain(
        "relève d'OpenAI ou de Mistral AI, comme pour Claude il relève d'Anthropic",
      );
      expect(flat).toContain(
        "Microsoft Copilot et Google Gemini ne sont pas pris en charge",
      );
      expect(flat).toContain("administrateur d'une organisation Microsoft 365");
      expect(flat).toContain("aux États-Unis et à l'anglais");
    });

    it("never says end-to-end, never promises, never calls the assistants safe, and uses no future tense", async () => {
      const { flat } = await otherSection();
      expect(flat.length).toBeGreaterThan(900);
      expect(flat).not.toMatch(FORBIDDEN_WORDING);
      expect(flat).not.toMatch(
        /inviolable|sans risque|infaillible|garanti|à l'abri|a été prévenu|annule|empêche|protégé contre/i,
      );
      expect(flat).not.toMatch(
        /(?<![\p{L}])(sûre?s?|sécuris\p{L}*|inoffensi\p{L}*|protég\p{L}*)(?![\p{L}])/iu,
      );
      expect(flat).not.toMatch(/\bsera\b|\bseront\b/);
    });

    it("keeps the header comment of the source up to date with phase 11", () => {
      expect(securiteSource).toContain("Phase 11 delivers");
    });
  },
);

// The one sentence of the section that no other suite exercises: the installed copy goes with the
// account that holds it.
describe("the skills section, retention sentence", () => {
  it("is true: the installed copy of a skill is deleted with the account that installed it", async () => {
    const world = await installedSkillPair("p9-10-account");
    const before = await env.DB.prepare(
      "SELECT count(*) AS n FROM skill_install WHERE user_id = ?1",
    )
      .bind(world.b.id)
      .first<{ n: number }>();
    expect(before?.n).toBe(1);
    await env.DB.prepare('DELETE FROM "user" WHERE "id" = ?1')
      .bind(world.b.id)
      .run();
    const after = await env.DB.prepare(
      "SELECT count(*) AS n FROM skill_install WHERE user_id = ?1",
    )
      .bind(world.b.id)
      .first<{ n: number }>();
    expect(after?.n).toBe(0);
  });
});
