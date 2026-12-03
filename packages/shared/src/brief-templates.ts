// The three brief templates of the service (plan 10-01, decisions F10, G4). A template is a set of
// required headings inside the five body fields of a brief (the title has none): a brief follows
// a template when every required heading opens a line of its field. The structure is checked by
// the server, deterministically; no new canonical form is involved (a templated brief is still
// canon_v 1 or 4), the template identifier is message metadata (10-02, 10-03).
//
// texte à valider par le porteur: the labels, the guidance sentences and the headings below are
// product wording, recorded as an owner check in .planning/WINDOWS.md. Changing a heading changes
// what the server asks of a brief written from the template, never what an already sent brief
// says. Guidance sentences and headings are server text: ASCII spaces, no markdown, no imperative,
// no tool name (they reach Claude through get_brief_template, 10-04). Erasable TypeScript only (no
// enum, namespace or parameter property).
import type { Brief } from "./brief.ts";

export const TEMPLATE_IDS = ["passation", "freelance", "integration"] as const;

export type TemplateId = (typeof TEMPLATE_IDS)[number];

// The five body fields, in the order of a brief.
export const TEMPLATE_FIELDS = [
  "objective",
  "context",
  "decisions",
  "constraints",
  "openQuestions",
] as const;

export type TemplateField = (typeof TEMPLATE_FIELDS)[number];

export interface TemplateFieldSpec {
  // One sentence of help for the field (a field helper on the web composer, the field line of
  // get_brief_template); ends with a full stop.
  guidance?: string;
  // The headings that must open a line of the field, in this order; each ends with « :».
  headings: readonly string[];
}

export interface BriefTemplate {
  // The French name shown to people.
  label: string;
  fields: Readonly<Record<TemplateField, TemplateFieldSpec>>;
}

export const BRIEF_TEMPLATES: Readonly<Record<TemplateId, BriefTemplate>> = {
  passation: {
    label: "Passation de dossier",
    fields: {
      objective: {
        guidance:
          "Ce que la personne qui reprend le dossier saura faire seule.",
        headings: ["Ce que la personne doit pouvoir faire seule :"],
      },
      context: {
        guidance: "L'état du dossier, les personnes et les accès utiles.",
        headings: [
          "Où en est le dossier :",
          "Personnes à connaître :",
          "Accès et outils :",
        ],
      },
      decisions: {
        guidance: "Les choix déjà arrêtés, qui ne sont plus à rediscuter.",
        headings: ["Déjà décidé :"],
      },
      constraints: {
        guidance: "Les échéances et les points de vigilance.",
        headings: ["Échéances :", "Points de vigilance :"],
      },
      openQuestions: {
        guidance: "Ce qui reste à trancher par la personne qui reprend.",
        headings: ["À trancher par la personne qui reprend :"],
      },
    },
  },
  freelance: {
    label: "Brief freelance",
    fields: {
      objective: {
        guidance: "Le livrable attendu.",
        headings: ["Livrable attendu :"],
      },
      context: {
        guidance: "L'entreprise, le projet et le public visé.",
        headings: ["Entreprise et projet :", "Public visé :"],
      },
      decisions: {
        guidance: "Les choix déjà faits.",
        headings: ["Choix déjà faits :"],
      },
      constraints: {
        guidance: "Le budget, le délai et le format de livraison.",
        headings: ["Budget :", "Délai :", "Format de livraison :"],
      },
      openQuestions: {
        guidance: "Les questions posées au freelance.",
        headings: ["Questions pour le freelance :"],
      },
    },
  },
  integration: {
    label: "Intégration",
    fields: {
      objective: {
        guidance:
          "Ce que la personne aura compris ou mis en place après sa première semaine.",
        headings: ["À la fin de la première semaine :"],
      },
      context: {
        guidance: "L'équipe, les outils et les premiers interlocuteurs.",
        headings: ["L'équipe :", "Les outils :", "Premiers interlocuteurs :"],
      },
      decisions: {
        guidance: "Les façons de travailler de l'équipe.",
        headings: ["Façons de travailler :"],
      },
      constraints: {
        guidance: "Les rituels, les horaires et les règles à connaître.",
        headings: ["Rituels et horaires :", "Règles à connaître :"],
      },
      openQuestions: {
        guidance: "Les premières questions à poser.",
        headings: ["Premières questions à poser :"],
      },
    },
  },
};

// A runtime guard for an identifier that arrives from outside the type system (a tool input, a
// form value, a stored column).
export function isTemplateId(value: unknown): value is TemplateId {
  return (
    typeof value === "string" &&
    (TEMPLATE_IDS as readonly string[]).includes(value)
  );
}

// The six field skeletons of a template: the headings of each field, one per line, and an empty
// title. Used by the web composer to prefill the form and by get_brief_template.
export function templateSkeleton(id: TemplateId): Record<keyof Brief, string> {
  const fields = BRIEF_TEMPLATES[id].fields;
  return {
    title: "",
    objective: fields.objective.headings.join("\n"),
    context: fields.context.headings.join("\n"),
    decisions: fields.decisions.headings.join("\n"),
    constraints: fields.constraints.headings.join("\n"),
    openQuestions: fields.openQuestions.headings.join("\n"),
  };
}

// A refusal names the field and the heading the server expects (server text, never what the
// sender wrote). `field` is « template » and `heading` empty for an identifier outside the three.
export type TemplateRefusal = {
  field: TemplateField | "template";
  heading: string;
};

// The text of a line or a heading as compared: NFC, lower-case, the typographic apostrophe read as
// the ASCII one.
function folded(text: string): string {
  return text.normalize("NFC").toLowerCase().replace(/’/gu, "'");
}

// « Budget : » is the label « Budget » then a colon.
function labelOf(heading: string): string {
  return heading.replace(/\s*:$/u, "");
}

// A line carries a heading when, after any number of leading spaces and at most one « - », it
// starts with the label and the colon, with at most one space (ASCII, U+00A0 or U+202F) before the
// colon (decision G4). A heading in the middle of a sentence therefore never counts (threat T-10-04).
function lineOpensWith(line: string, label: string): boolean {
  const rest = folded(line).replace(/^ *(?:- )?/u, "");
  if (!rest.startsWith(label)) {
    return false;
  }
  return /^[   ]?:/u.test(rest.slice(label.length));
}

// Does the brief follow the template: every required heading opens a line of its field. The first
// missing heading, in field then heading order, is the refusal.
export function checkTemplate(
  id: TemplateId,
  brief: Brief,
): { ok: true } | { ok: false; refusal: TemplateRefusal } {
  if (!isTemplateId(id)) {
    return { ok: false, refusal: { field: "template", heading: "" } };
  }
  for (const field of TEMPLATE_FIELDS) {
    const lines = brief[field].split(/\r\n?|\n/u);
    for (const heading of BRIEF_TEMPLATES[id].fields[field].headings) {
      const label = folded(labelOf(heading));
      if (!lines.some((line) => lineOpensWith(line, label))) {
        return { ok: false, refusal: { field, heading } };
      }
    }
  }
  return { ok: true };
}
