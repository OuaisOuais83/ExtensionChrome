// The option facts of a brief (plan 10-04, 10-UI-SPEC D154, D157, D163; composition only, no new
// class): the rows « Modèle » and « Actions à suivre » of a DefinitionList and the read-once Alert,
// shared by the confirmation page of the sender and the pages of the recipient (the read-once notice of the confirmation page, D163, lives in confirmer.tsx with the page's own copy). A brief without an
// option adds nothing, so its pages keep every byte of phase 9. The label of a template is server
// text; the actions themselves are never shown here (they are a part of the content block).
import { BRIEF_TEMPLATES, type TemplateId } from "@relay/shared";
import { Alert } from "../ui/components.tsx";
import { fmtInt, fr, plural } from "../ui/page.tsx";

export const OPTION_FACT_TERMS = {
  template: "Modèle",
  actions: "Actions à suivre",
} as const;

export interface OptionFactsInput {
  template: TemplateId | null;
  actionCount: number;
}

// The rows to add to the facts of the page, in the order of the spec. `count` words the actions the
// way the recipient pages do (« 2 actions »); `bare` is the confirmation page's bare number.
export function optionFactItems(
  input: OptionFactsInput,
  style: "count" | "bare",
): { term: string; detail: string }[] {
  const rows: { term: string; detail: string }[] = [];
  if (input.template !== null) {
    rows.push({
      term: OPTION_FACT_TERMS.template,
      detail: BRIEF_TEMPLATES[input.template].label,
    });
  }
  if (input.actionCount > 0) {
    rows.push({
      term: OPTION_FACT_TERMS.actions,
      detail:
        style === "bare"
          ? fmtInt(input.actionCount)
          : `${fmtInt(input.actionCount)} ${plural(input.actionCount, "action", "actions")}`,
    });
  }
  return rows;
}

// D154: the warn Alert of the recipient's decision page, before the decision (« avant la lecture »).
export function ReadOnceDecisionAlert(props: {
  productName: string;
  senderEmail: string;
}) {
  return (
    <Alert kind="warn" lead={fr("Brief à lecture unique.")}>
      {fr(
        `Après la première lecture, sur ce site ou par votre Claude, son texte sera effacé de ${props.productName} : ni vous ni ${props.senderEmail} ne pourrez le rouvrir.`,
      )}
    </Alert>
  );
}
