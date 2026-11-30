// French status page of an image probe, in the shared app shell. Reads like a diagnostic report:
// two counters as Display figures, three timestamps and one sentence on how to interpret them.
// Nothing on the page can identify anyone. Spike tooling: it may disappear, so it only receives
// the shared stylesheet and headers (UI-SPEC P9).
import type { ProbeRow } from "../spike/image-probe.ts";
import { DefinitionList } from "../ui/components.tsx";
import { Page, renderPage } from "../ui/page.tsx";

function iso(epochMs: number | null): string {
  return epochMs === null ? "aucun" : new Date(epochMs).toISOString();
}

// hono/jsx escapes every interpolated string.
function SondePage(props: { probe: ProbeRow; productName: string }) {
  const { probe } = props;
  return (
    <Page
      title="Sonde d'image Markdown"
      productName={props.productName}
      shell="app"
    >
      <h1>Sonde d'image Markdown</h1>
      <DefinitionList
        figures
        items={[
          {
            term: "Chargements depuis l'infrastructure d'Anthropic (160.79.104.0/21)",
            detail: String(probe.hits_anthropic),
          },
          {
            term: "Autres chargements (votre navigateur ou un autre service)",
            detail: String(probe.hits_other),
          },
        ]}
      />
      <p>{`Créée le : ${iso(probe.created_at)}`}</p>
      <p>{`Premier chargement : ${iso(probe.first_hit_at)}`}</p>
      <p>{`Dernier chargement : ${iso(probe.last_hit_at)}`}</p>
      <p>
        Comment lire ce résultat : un chargement depuis Anthropic signifie que
        l'image a été récupérée côté serveur ; un autre chargement signifie que
        la page qui affiche la réponse de Claude l'a chargée ; zéro signifie
        qu'elle n'a pas été chargée.
      </p>
    </Page>
  );
}

export function renderSondePage(
  probe: ProbeRow,
  productName: string,
): Promise<Response> {
  return renderPage(SondePage({ probe, productName }));
}
