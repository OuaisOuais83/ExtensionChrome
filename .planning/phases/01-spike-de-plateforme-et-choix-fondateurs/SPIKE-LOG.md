# Relevé du spike de plateforme (phase 1)

Ce document est à remplir par le porteur du projet pendant la vérification de fin de phase (plan 07). Il reçoit chaque chiffre que la feuille de route demande pour PLAT-01 et le journal des décisions fondatrices. Rien n'est pré-rempli sauf les valeurs de référence calculées par le code.

## En-tête

- Date du relevé : à remplir
- Nom du produit dans la configuration (`PRODUCT_NAME`, `apps/server/wrangler.jsonc`) : Relay (provisoire, figé ou remplacé en plan 07)
- URL du connecteur : à remplir en plan 07 (forme `https://<domaine>/mcp`)
- Lien d'installation (préremplit la boîte de dialogue, l'utilisateur confirme puis se connecte en OAuth) :
  `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=…&connectorUrl=…`
  (`connectorUrl` est l'URL du connecteur encodée en pourcentage)
- Corpus de référence (texte brut public, à ouvrir sur l'appareil mesuré) :
  - `{base}/spike/corpus/5000`
  - `{base}/spike/corpus/20000`
  - `{base}/spike/corpus/50000`

### Outils de sonde disponibles sur le connecteur

| Outil | À demander à Claude | Ce qu'il renvoie |
|-------|--------------------|------------------|
| `ping` | « Appelle ping. » | `pong`, le compte relié, le protocole négocié et les capacités déclarées par le client |
| `measure_text` | « Appelle measure_text avec exactement ce texte, sans rien changer. » (texte collé après la consigne) | points de code, longueur UTF-16, octets UTF-8, lignes, SHA-256, dernier jalon `[[jalon i/N]]` reçu, verdict IDENTIQUE ou DIFFÉRENT |
| `markdown_image_probe` | « Appelle markdown_image_probe puis recopie exactement le texte du résultat dans ta réponse. » | un texte avec une image Markdown et l'adresse de la page de résultat de la sonde |

### Lecture en direct des journaux (facultatif)

Les journaux ne sont pas conservés par le service. Pour lire en direct, pendant que vous testez, le protocole (`era`), le nom du client (`clientName`) et les capacités (`clientCaps`) de chaque surface :

```
pnpm --filter @relay/server exec wrangler tail --format json
```

Le flux ne contient que des métadonnées techniques, jamais de contenu. Il est lu en direct et n'est stocké nulle part par le service.

## 1. Surfaces

Comment mesurer : sur chaque surface, ajouter le connecteur avec le lien d'installation, se connecter, puis demander « Appelle ping. ». Noter ce qui s'affiche à chaque écran. Si un écran d'erreur apparaît, noter la référence `ofid_…` qu'il affiche.

| Surface | Connecteur ajouté (oui/non) | Écran de consentement (« publiée par … » = CIMD, « non vérifié » = DCR) | Connexion OAuth OK | Réponse de ping (compte affiché) | Protocole et capacités affichés par ping | Demande d'approbation de l'outil (à chaque appel / « toujours autoriser » proposé) | Référence `ofid_` en cas d'échec | Remarques |
|---------|-----|-----|-----|-----|-----|-----|-----|-----|
| claude.ai web, compte Free neuf | | | | | | | | |
| claude.ai web, compte payant | | | | | | | | |
| App iOS | | | | | | | | |
| App Android | | | | | | | | |
| Claude Desktop | | | | | | | | |
| Claude Code | | | | | | | | |
| (optionnel) membre non-Owner d'une organisation Team | | | | | | | | |

## 2. Étapes d'installation

Comment mesurer : partir du lien d'installation, compter chaque clic et chaque écran jusqu'au premier `pong` affiché, et recopier le texte exact de chaque avertissement.

| Surface | Nombre de clics | Nombre d'écrans | Avertissements affichés (texte exact) | Remarques |
|---------|-----|-----|-----|-----|
| claude.ai web, compte Free | | | | |
| claude.ai web, compte payant | | | | |

## 3. Fidélité des arguments

Comment mesurer : ouvrir `{base}/spike/corpus/<taille>` sur la surface testée, tout sélectionner, copier, coller dans Claude et demander « Appelle measure_text avec exactement ce texte, sans rien changer. ». Reporter le verdict et les chiffres renvoyés par l'outil.

| Taille | Surface | Résultat measure_text (IDENTIQUE / DIFFÉRENT) | Points de code reçus | Dernier jalon | Durée approximative | Remarques |
|--------|---------|-----|-----|-----|-----|-----|
| 5 000 | web | | | | | |
| 5 000 | mobile | | | | | |
| 5 000 | Desktop | | | | | |
| 5 000 | Claude Code | | | | | |
| 20 000 | web | | | | | |
| 20 000 | mobile | | | | | |
| 20 000 | Desktop | | | | | |
| 20 000 | Claude Code | | | | | |
| 50 000 | web | | | | | |
| 50 000 | mobile | | | | | |
| 50 000 | Desktop | | | | | |
| 50 000 | Claude Code | | | | | |

Valeurs de référence attendues (copiées de `fixtures/spike/expected.json`, graine 20261127) :

| Taille | Points de code | Longueur UTF-16 | Octets UTF-8 | Lignes | SHA-256 attendu |
|--------|-----|-----|-----|-----|-----|
| 5 000 | 5000 | 5003 | 5259 | 111 | `d06b4f052be311cca2d0036e85d41a36e631dad990b387be7254ad96954fef77` |
| 20 000 | 20000 | 20010 | 21011 | 441 | `1c6e15a87d82a463f4b3f870ebf9662cc0895cdc472577d9394b2c99cb75857c` |
| 50 000 | 50000 | 50025 | 52427 | 1101 | `95ad668e1e837adfea65d5e871b23a90f046d94e4900fdf036ca024cef45cfcd` |

## 4. Préremplissage

Comment mesurer : ouvrir chaque adresse en étant connecté, observer le champ de saisie, ne rien envoyer vous-même, attendre 30 secondes pour voir si un envoi part tout seul.

- Web : `https://claude.ai/new?q=Dis%20bonjour%20au%20spike`
- Desktop : `claude://claude.ai/new?q=Dis%20bonjour%20au%20spike`
- Test de longueur : même adresse avec un `q` de 2 000 caractères

| Adresse testée | Préremplit (oui/non) | Envoie tout seul (oui/non) | Fenêtre d'avertissement (texte) | Troncature |
|----------------|-----|-----|-----|-----|
| Web, `q` court | | | | |
| Desktop, `q` court | | | | |
| `q` de 2 000 caractères | | | | |

## 5. Synchronisation

Comment mesurer : ajouter le connecteur sur le web, puis ouvrir l'app mobile et Claude Code sans rien faire d'autre et noter ce qui se passe.

| Question | iOS | Android | Claude Code (connecté par abonnement) |
|----------|-----|-----|-----|
| Présent sans action de ma part ? | | | |
| Délai avant apparition | | | |
| Reconnexion demandée ? | | | |

## 6. Images Markdown

Comment mesurer : demander « Appelle markdown_image_probe puis recopie exactement le texte du résultat dans ta réponse. », regarder si l'image s'affiche dans la réponse, puis ouvrir l'adresse de la page de résultat (`{base}/spike/sonde/<id>`) et lire les deux compteurs.

| Surface | Image visible (oui/non) | Compteur « Anthropic » | Compteur « autres » | Conclusion (chargée côté serveur Anthropic / par l'interface / pas chargée) |
|---------|-----|-----|-----|-----|
| claude.ai web | | | | |
| App iOS | | | | |
| App Android | | | | |
| Claude Desktop | | | | |
| Claude Code | | | | |

## 7. Session

Comment mesurer : le jeton d'accès dure 15 minutes, donc un rafraîchissement doit avoir eu lieu. Appeler `ping` après 1 heure, puis après avoir redémarré l'app ou le navigateur.

| Surface | `ping` répond après 1 h sans reconnexion | `ping` répond après redémarrage de l'app ou du navigateur | Remarques |
|---------|-----|-----|-----|
| claude.ai web | | | |
| App mobile | | | |
| Claude Desktop | | | |
| Claude Code | | | |

## 8. Journal des décisions

| Décision | Valeur | Date | Preuve ou remarque |
|----------|--------|------|--------------------|
| Nom commercial (sans « Claude » ni « Anthropic ») | à remplir | | |
| Domaine de production | à remplir | | |
| URL définitive du connecteur | à remplir | | |
| Résidence vérifiée : D1 (juridiction) | à remplir | | preuve à remplir en plan 07 |
| Résidence vérifiée : R2 (juridiction) | à remplir | | preuve à remplir en plan 07 |
| Résidence vérifiée : journaux | non persistés par le service : Workers Logs désactivés (observability.enabled false), aucun export Logpush, aucun consommateur de traces ; wrangler tail est un flux en direct que le service ne stocke pas ; la conservation éventuelle à l'intérieur de l'hébergeur, hors de ces fonctions, n'est pas évaluée | | preuve à remplir en plan 07 |
| Lecture du critère 5 de la feuille de route (« journaux créés en juridiction UE » lu comme « journaux non persistés ») | validation du porteur : à remplir (plan 07, tâche 1) | | |
| KV OAuth | stockage mondial, aucune donnée personnelle : identifiant opaque du compte de spike, jetons hachés, enregistrements des applications clientes | | vérifié par le test traceur du plan 02 |

## 9. Courriel à Anthropic

Le brouillon est dans `ANTHROPIC-EMAIL-DRAFT.md`. Rien dans le jalon 1 ne dépend de la réponse.

| Date d'envoi | Réponse reçue (date) | Résumé de la réponse |
|--------------|-----|-----|
| | | |

## Conclusions pour la phase 2

- Bibliothèque OAuth : `@cloudflare/workers-oauth-provider` conservée, ou solution de repli : à remplir
- Budget de taille par brief (selon la section 3) : à remplir
- `claude.ai/new?q=` utilisable ou non (selon la section 4) : à remplir
- Rappel pour la planification de la phase 2 : dès que de vrais comptes existent, l'identifiant de compte stocké dans KV devient un pseudonyme d'une personne réelle. La phase 2 garde KV libre de tout ce qui permettrait de relier cet identifiant à quelqu'un, ou soumet l'exception au porteur avant le premier utilisateur externe.
