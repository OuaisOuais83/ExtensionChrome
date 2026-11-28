// French status page of an image probe. Reads like a diagnostic report: two counters, three
// timestamps and one sentence on how to interpret them. Nothing on the page can identify anyone.
import type { ProbeRow } from "../spike/image-probe.ts";

const CSP = "default-src 'none'; style-src 'unsafe-inline'";

function iso(epochMs: number | null): string {
  return epochMs === null ? "aucun" : new Date(epochMs).toISOString();
}

// hono/jsx escapes every interpolated string.
function SondePage(props: { probe: ProbeRow }) {
  const { probe } = props;
  return (
    <html lang="fr">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Sonde d'image Markdown</title>
        <style>
          {
            "body{font-family:system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem;line-height:1.5}dt{font-weight:600;margin-top:1rem}dd{margin:0;font-size:1.5rem}"
          }
        </style>
      </head>
      <body>
        <h1>Sonde d'image Markdown</h1>
        <dl>
          <dt>
            Chargements depuis l'infrastructure d'Anthropic (160.79.104.0/21)
          </dt>
          <dd>{String(probe.hits_anthropic)}</dd>
          <dt>Autres chargements (votre navigateur ou un autre service)</dt>
          <dd>{String(probe.hits_other)}</dd>
        </dl>
        <p>{`Créée le : ${iso(probe.created_at)}`}</p>
        <p>{`Premier chargement : ${iso(probe.first_hit_at)}`}</p>
        <p>{`Dernier chargement : ${iso(probe.last_hit_at)}`}</p>
        <p>
          Comment lire ce résultat : un chargement depuis Anthropic signifie que
          l'image a été récupérée côté serveur ; un autre chargement signifie
          que la page qui affiche la réponse de Claude l'a chargée ; zéro
          signifie qu'elle n'a pas été chargée.
        </p>
      </body>
    </html>
  );
}

export function renderSondePage(probe: ProbeRow): Response {
  return new Response(`<!doctype html>${SondePage({ probe }).toString()}`, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": CSP,
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
}
