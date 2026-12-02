// The French sentences of the skill rules and flags, written once (plan 09-03, decision S4; the
// table of 09-UI-SPEC.md « Rule sentences » and « Flag labels »). The tool answer, the deposit page
// and the confirmation page all print these and nothing else, so a refusal reads the same on every
// surface and is server-authored (I3).
//
// A sentence may contain the number of a line and the name of a power field taken from the fixed
// POWER_FIELDS list, and the product name: never a character of the submitted text (T-09-05). The
// sentences are plain text with ordinary spaces; the pages apply fr() for French typography, the
// model-facing text keeps them as they are.
import type {
  PowerField,
  SkillFlagCode,
  SkillRefusal,
  SkillRule,
} from "@relay/shared";

// pas_skill_md is the rule of the web deposit only (a file that is not SKILL.md): it has no code in
// the shared validator.
export type SkillRuleCode = SkillRule | "pas_skill_md";

export interface SkillRuleRefusal {
  rule: SkillRuleCode;
  line?: number;
  field?: PowerField;
}

// « la ligne 4 », or « une ligne » when the validator gave no line (every rule that names a line
// always has one; the fallback only keeps the sentence whole).
function lineRef(line: number | undefined): string {
  return line === undefined ? "une ligne" : `la ligne ${line}`;
}

// The sentence of a refusal, without prefix: « Skill refusée : » is added by the surface.
export function skillRuleSentence(
  refusal: SkillRuleRefusal | SkillRefusal,
  productName: string,
): string {
  const { line } = refusal;
  switch (refusal.rule) {
    case "encodage":
      return "le texte n'est pas de l'UTF-8 valide";
    case "controle":
      return "le texte contient un caractère de contrôle";
    case "vide":
      return "le fichier est vide";
    case "trop_gros":
      return "le fichier dépasse 100 Ko";
    case "entete_absent":
      return "l'en-tête (entre deux lignes ---) manque au début du fichier";
    case "entete_non_supporte":
      return `${lineRef(line)} de l'en-tête utilise une syntaxe que ${productName} n'accepte pas`;
    case "champ_double":
      return `le champ de ${lineRef(line)} apparaît deux fois`;
    case "champ_de_pouvoir":
      return `le champ ${refusal.field ?? "de pouvoir"} (${line === undefined ? "ligne inconnue" : `ligne ${line}`}) donne des pouvoirs à la skill`;
    case "champ_non_standard":
      return `${lineRef(line)} de l'en-tête contient un champ hors du format standard (name, description, license, compatibility, metadata)`;
    case "nom_invalide":
      return "le nom doit faire de 1 à 64 caractères : minuscules, chiffres et tirets simples";
    case "nom_reserve":
      return "ce nom est réservé (il commence par anthropic, claude ou hopbrief, ou c'est celui d'une skill intégrée)";
    case "description_invalide":
      return "la description doit faire de 1 à 1 024 caractères";
    case "licence_invalide":
      return "la licence doit faire au plus 200 caractères";
    case "compatibilite_invalide":
      return "le champ compatibility doit faire au plus 500 caractères";
    case "metadata_invalide":
      return "le champ metadata doit contenir au plus 20 paires nom : valeur simples";
    case "commande_au_chargement":
      return `${lineRef(line)} contient une commande exécutée au chargement (!\` ou \`\`\`!), ou une variable ($ARGUMENTS, $1, \${…}) sur une ligne qui contient \`, ~ ou !`;
    case "substitution":
      return `${lineRef(line)} contient une variable de commande ($ARGUMENTS, $1, \${…}) : ${productName} n'en accepte aucune dans une skill partagée`;
    case "mention":
      return `${lineRef(line)} contient une mention @ (fichier, dossier, ressource ou agent) : ${productName} n'en accepte aucune dans une skill partagée`;
    case "pas_skill_md":
      return "déposez le seul fichier SKILL.md : une archive .zip ou un autre fichier n'est pas accepté";
  }
}

// The labels of the heuristic flags (D136): what a flagged line is about, never a verdict.
export const SKILL_FLAG_LABELS: Record<SkillFlagCode, string> = {
  lien: "lien vers un site extérieur",
  telechargement: "téléchargement de fichier (curl, wget)",
  execution: "exécution de commande",
  base64: "long bloc encodé (base64)",
  secret: "mention de secrets (mots de passe, clés, fichiers .env ou .ssh)",
  envoi: "consigne d'envoi (e-mail, webhook, outil d'envoi)",
  dissimulation: "formule de dissimulation",
  invisible: "caractère invisible",
  commentaire_html: "commentaire HTML caché",
  fichier_absent: "renvoi à un fichier absent d'une skill d'un seul fichier",
};
