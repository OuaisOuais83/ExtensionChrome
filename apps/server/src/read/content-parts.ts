// The labelled parts of a message, for the readers that show it (plan 08-02). A brief is six parts
// in a fixed order, a reply one, a skill one (plan 09-03, shown raw as « SKILL.md » until the
// dedicated skill views of the later plans replace this temporary rendering). The pages feed the result to UntrustedBlock one block per part and
// count the invisible characters over all of them, so the three readers (confirmation page,
// reading page, sender's page) share one list and none can show a part another leaves out.
import type { Brief, MessageContent } from "@relay/shared";

export interface ContentPart {
  label: string;
  text: string;
}

export interface ContentLabels {
  brief: Record<keyof Brief, string>;
  reply: string;
}

// The word that heads the text of a reply wherever a reader shows it as a part.
export const REPLY_PART_LABEL = "Réponse";

// The word that heads the text of a skill wherever a reader shows it as a part: the name of its file.
export const SKILL_PART_LABEL = "SKILL.md";

// The word that heads the actions of a brief wherever a reader shows them as a part (plan 10-03):
// the heading of the canonical text without its marks.
export const ACTIONS_PART_LABEL = "Actions à suivre";

export function contentParts(
  content: MessageContent,
  labels: ContentLabels,
): ContentPart[] {
  if (content.kind === "reply") {
    return [{ label: labels.reply, text: content.reply.text }];
  }
  if (content.kind === "skill") {
    return [{ label: SKILL_PART_LABEL, text: content.skill.text }];
  }
  const { brief } = content;
  const parts: ContentPart[] = [
    { label: labels.brief.title, text: brief.title },
    { label: labels.brief.objective, text: brief.objective },
    { label: labels.brief.context, text: brief.context },
    { label: labels.brief.decisions, text: brief.decisions },
    { label: labels.brief.constraints, text: brief.constraints },
    { label: labels.brief.openQuestions, text: brief.openQuestions },
  ];
  // The actions are one more part, numbered like the canonical text (a brief without any keeps its
  // six parts).
  if (content.actions !== undefined && content.actions.length > 0) {
    parts.push({
      label: ACTIONS_PART_LABEL,
      text: content.actions
        .map((action, index) => `${index + 1}. ${action}`)
        .join("\n"),
    });
  }
  return parts;
}
