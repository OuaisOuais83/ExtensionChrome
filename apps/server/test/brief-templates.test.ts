// Plan 10-01 (decision G4, UI-SPEC « Copywriting Contract »): the three server-defined brief
// templates and the structural check of a brief against one. A template is a set of headings that
// must open a line of a field (threat T-10-04: a heading inside a sentence does not count). The
// wording is an owner check (« texte à valider par le porteur », recorded in WINDOWS.md).
import {
  BRIEF_TEMPLATES,
  type Brief,
  checkTemplate,
  isTemplateId,
  TEMPLATE_IDS,
  type TemplateId,
  templateSkeleton,
  validateBrief,
} from "@relay/shared";
import { describe, expect, it } from "vitest";

// The headings of 10-CONTEXT.md « Specific Ideas », field by field.
const EXPECTED: Record<
  TemplateId,
  {
    label: string;
    headings: Record<
      "objective" | "context" | "decisions" | "constraints" | "openQuestions",
      string[]
    >;
  }
> = {
  passation: {
    label: "Passation de dossier",
    headings: {
      objective: ["Ce que la personne doit pouvoir faire seule :"],
      context: [
        "Où en est le dossier :",
        "Personnes à connaître :",
        "Accès et outils :",
      ],
      decisions: ["Déjà décidé :"],
      constraints: ["Échéances :", "Points de vigilance :"],
      openQuestions: ["À trancher par la personne qui reprend :"],
    },
  },
  freelance: {
    label: "Brief freelance",
    headings: {
      objective: ["Livrable attendu :"],
      context: ["Entreprise et projet :", "Public visé :"],
      decisions: ["Choix déjà faits :"],
      constraints: ["Budget :", "Délai :", "Format de livraison :"],
      openQuestions: ["Questions pour le freelance :"],
    },
  },
  integration: {
    label: "Intégration",
    headings: {
      objective: ["À la fin de la première semaine :"],
      context: ["L'équipe :", "Les outils :", "Premiers interlocuteurs :"],
      decisions: ["Façons de travailler :"],
      constraints: ["Rituels et horaires :", "Règles à connaître :"],
      openQuestions: ["Premières questions à poser :"],
    },
  },
};

const FIELDS = [
  "objective",
  "context",
  "decisions",
  "constraints",
  "openQuestions",
] as const;

// A brief that follows `id`: every heading opens a line of its field, followed by some text.
function followingBrief(
  id: TemplateId,
  shape: (heading: string) => string,
): Brief {
  const field = (name: (typeof FIELDS)[number]): string =>
    EXPECTED[id].headings[name]
      .map((heading) => `${shape(heading)} du texte`)
      .join("\n");
  return {
    title: "Un brief de test",
    objective: field("objective"),
    context: field("context"),
    decisions: field("decisions"),
    constraints: field("constraints"),
    openQuestions: field("openQuestions"),
  };
}

describe("BRIEF_TEMPLATES", () => {
  it("holds exactly passation, freelance and integration", () => {
    expect([...TEMPLATE_IDS]).toEqual([
      "passation",
      "freelance",
      "integration",
    ]);
    expect(Object.keys(BRIEF_TEMPLATES).sort()).toEqual(
      [...TEMPLATE_IDS].sort(),
    );
  });

  it("carries the labels and the headings of the context, field by field", () => {
    for (const id of TEMPLATE_IDS) {
      expect(BRIEF_TEMPLATES[id].label).toBe(EXPECTED[id].label);
      for (const field of FIELDS) {
        expect(
          [...(BRIEF_TEMPLATES[id].fields[field]?.headings ?? [])],
          `${id}.${field}`,
        ).toEqual(EXPECTED[id].headings[field]);
      }
    }
  });

  it("gives guidance sentences that are server text: no markdown, no line break, ASCII spaces", () => {
    for (const id of TEMPLATE_IDS) {
      for (const field of FIELDS) {
        const guidance = BRIEF_TEMPLATES[id].fields[field]?.guidance;
        if (guidance === undefined) {
          continue;
        }
        expect(guidance, `${id}.${field}`).not.toMatch(/[\n*_`#<>  ]/);
        expect(guidance.endsWith(".")).toBe(true);
      }
    }
  });

  it("guards an identifier at runtime", () => {
    expect(isTemplateId("passation")).toBe(true);
    expect(isTemplateId("freelance")).toBe(true);
    expect(isTemplateId("integration")).toBe(true);
    for (const bad of [
      "",
      "Passation",
      "inconnu",
      "__proto__",
      null,
      undefined,
      3,
    ]) {
      expect(isTemplateId(bad), String(bad)).toBe(false);
    }
  });
});

describe("templateSkeleton", () => {
  it("gives the six field skeletons: the headings joined by LF, an empty title", () => {
    const skeleton = templateSkeleton("passation");
    expect(Object.keys(skeleton)).toEqual([
      "title",
      "objective",
      "context",
      "decisions",
      "constraints",
      "openQuestions",
    ]);
    expect(skeleton.title).toBe("");
    expect(skeleton.context).toBe(
      "Où en est le dossier :\nPersonnes à connaître :\nAccès et outils :",
    );
    expect(skeleton.objective).toBe(
      "Ce que la personne doit pouvoir faire seule :",
    );
    for (const id of TEMPLATE_IDS) {
      for (const field of FIELDS) {
        expect(templateSkeleton(id)[field]).toBe(
          EXPECTED[id].headings[field].join("\n"),
        );
      }
    }
  });
});

describe("checkTemplate", () => {
  it("accepts the skeleton filled with text after each heading, for every template", () => {
    for (const id of TEMPLATE_IDS) {
      const brief = followingBrief(id, (heading) => heading);
      expect(checkTemplate(id, brief), id).toEqual({ ok: true });
      // And a brief that follows a template is still a valid brief.
      expect(validateBrief(brief).ok, id).toBe(true);
    }
  });

  it("tolerates leading spaces, one leading « - », case and the space before the colon", () => {
    const id: TemplateId = "passation";
    const variants: Array<(heading: string) => string> = [
      (heading) => `   ${heading}`,
      (heading) => `- ${heading}`,
      (heading) => `  - ${heading}`,
      (heading) => heading.toLowerCase(),
      (heading) => heading.toUpperCase(),
      (heading) => heading.replace(" :", ":"),
      (heading) => heading.replace(" :", " :"),
      (heading) => heading.replace(" :", " :"),
      // A decomposed accent is the same heading after NFC.
      (heading) => heading.normalize("NFD"),
    ];
    for (const [index, shape] of variants.entries()) {
      const brief = followingBrief(id, shape);
      expect(checkTemplate(id, brief), `variant ${index}`).toEqual({
        ok: true,
      });
    }
  });

  it("accepts a typographic apostrophe where the heading has an ASCII one", () => {
    const brief = followingBrief("integration", (heading) =>
      heading.replace("'", "’"),
    );
    expect(checkTemplate("integration", brief)).toEqual({ ok: true });
  });

  it("refuses a heading inside a sentence, naming the field and the heading", () => {
    const brief = followingBrief("passation", (heading) => heading);
    brief.context = brief.context.replace(
      "Où en est le dossier :",
      "Voici où en est le dossier :",
    );
    expect(checkTemplate("passation", brief)).toEqual({
      ok: false,
      refusal: { field: "context", heading: "Où en est le dossier :" },
    });
  });

  it("refuses a heading that sits in another field, and the first missing one in field order", () => {
    const brief = followingBrief("freelance", (heading) => heading);
    brief.constraints = "Pas de rubrique ici.";
    expect(checkTemplate("freelance", brief)).toEqual({
      ok: false,
      refusal: { field: "constraints", heading: "Budget :" },
    });
    const swapped = followingBrief("freelance", (heading) => heading);
    swapped.objective = swapped.context;
    expect(checkTemplate("freelance", swapped)).toEqual({
      ok: false,
      refusal: { field: "objective", heading: "Livrable attendu :" },
    });
  });

  it("refuses a colon-less heading and a heading preceded by other text on its line", () => {
    const base = followingBrief("freelance", (heading) => heading);
    expect(
      checkTemplate("freelance", {
        ...base,
        decisions: "Choix déjà faits du texte",
      }),
    ).toEqual({
      ok: false,
      refusal: { field: "decisions", heading: "Choix déjà faits :" },
    });
    expect(
      checkTemplate("freelance", {
        ...base,
        decisions: "* Choix déjà faits : du texte",
      }),
    ).toEqual({
      ok: false,
      refusal: { field: "decisions", heading: "Choix déjà faits :" },
    });
  });

  it("refuses an unknown identifier at runtime as well as by its type", () => {
    const brief = followingBrief("passation", (heading) => heading);
    // @ts-expect-error an identifier outside the three is refused by the type
    const result = checkTemplate("inconnu", brief);
    expect(result.ok).toBe(false);
  });
});
