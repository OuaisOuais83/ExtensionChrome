---
audit_acknowledged:
  milestone: v1.0
  at: 2026-12-02
  status: unknown
---

# Quick : « Ouvrir dans Claude » (2026-12-01)

Décision du propriétaire : réduire la friction de lecture à « clic, Entrée ».

## Fait

- `src/core/claude-link.ts` : phrase fixe « Ouvre mes briefs ${PRODUCT_NAME} en attente » et lien `https://claude.ai/new?q=` + `encodeURIComponent(phrase)`. Aucune donnée de message n'y entre.
- `src/ui/open-in-claude.tsx` : bouton secondaire (nouvel onglet, `rel="noopener noreferrer"`) + `CopyField` de la phrase + une ligne d'aide. Aucune classe CSS ni changement de CSP.
- `/messages` : affiché seulement s'il y a au moins un message à décider. Page de décision : après Accepter / Refuser (ordre inchangé).
- Push : la charge utile « arrivee » porte `ask` (la même phrase) ; `sw.js` ajoute l'action « Ouvrir dans Claude » qui ouvre le lien fixe. Le clic par défaut ouvre toujours la page de décision. Le corps de la notification ne change pas.

## Choix à connaître

- `sw.js` ne contient ni phrase ni nom de produit : la phrase vient de la charge utile écrite par le serveur. Les tests de littéraux de `push-scripts.test.ts` autorisent explicitement deux littéraux : le préfixe `https://claude.ai/new?q=` et le libellé de l'action.
- Les tests « pas de textarea avant la décision » acceptent désormais le seul champ `ouvrir-claude` (phrase fixe).
