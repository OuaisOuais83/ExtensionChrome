import { openInClaudePhrase, openInClaudeUrl } from "../core/claude-link.ts";
import { Button, CopyField } from "./components.tsx";
import { fr } from "./page.tsx";

// The secondary « Ouvrir dans Claude » action (owner decision 2026-12-01): a link to claude.ai
// whose prefilled text is the fixed phrase of core/claude-link.ts, and the same phrase in a copy
// field for when the prefill does not show. Nothing a message holds is ever passed in here.
export function OpenInClaude(props: { productName: string }) {
  return (
    <section class="flow-section">
      <div class="actions">
        <Button
          variant="secondary"
          href={openInClaudeUrl(props.productName)}
          external
        >
          Ouvrir dans Claude
        </Button>
      </div>
      <CopyField
        id="ouvrir-claude"
        label="Texte à coller dans Claude"
        value={openInClaudePhrase(props.productName)}
        hint={fr(
          "Si le texte n'apparaît pas dans Claude, collez-le : sélectionnez-le ici, copiez-le (Ctrl+C ou Cmd+C), puis collez-le dans Claude.",
        )}
        rows={2}
        copy
        copyWhat="le texte à coller dans Claude"
      />
    </section>
  );
}
