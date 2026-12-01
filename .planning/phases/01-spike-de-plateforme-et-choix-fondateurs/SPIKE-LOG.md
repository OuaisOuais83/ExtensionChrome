# Relevé du spike de plateforme (phase 1)

Ce document est à remplir par le porteur du projet pendant la vérification de fin de phase (plan 07). Il reçoit chaque chiffre que la feuille de route demande pour PLAT-01 et le journal des décisions fondatrices. Rien n'est pré-rempli sauf les valeurs de référence calculées par le code.

## En-tête

- Date du relevé : à remplir par le porteur pendant la vérification de fin de phase (décisions fondatrices figées le 2026-12-01)
- Nom du produit dans la configuration (`PRODUCT_NAME`, `apps/server/wrangler.jsonc`) : HopBrief (figé le 2026-12-01)
- URL du connecteur : `https://app.hopbrief.com/mcp`
- Page sécurité : `https://app.hopbrief.com/securite`
- Commande Claude Code : `claude mcp add --transport http hopbrief https://app.hopbrief.com/mcp`
- Lien d'installation (préremplit la boîte de dialogue, l'utilisateur confirme puis se connecte en OAuth) :
  `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=HopBrief&connectorUrl=https%3A%2F%2Fapp.hopbrief.com%2Fmcp`
  (`connectorUrl` est l'URL du connecteur encodée en pourcentage)
- Corpus de référence (texte brut public, à ouvrir sur l'appareil mesuré) :
  - `https://app.hopbrief.com/spike/corpus/5000`
  - `https://app.hopbrief.com/spike/corpus/20000`
  - `https://app.hopbrief.com/spike/corpus/50000`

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
| Nom commercial (sans « Claude » ni « Anthropic ») | HopBrief | 2026-12-01 | réponse du porteur au point de décision du plan 07 (option app-host) ; garde de marque : 0 occurrence de claude / anthropic / claud / klod / clode dans « HopBrief hopbrief.com » |
| Domaine de production | hopbrief.com (acheté chez Cloudflare Registrar, zone active, id `54eee0226370eccc9c978493493f1822`, serveurs de noms kyree / lily.ns.cloudflare.com) | 2026-12-01 | zone `active` lue par l'API Cloudflare |
| URL définitive du connecteur | `https://app.hopbrief.com/mcp` (option app-host : un seul hôte, `app.hopbrief.com`, aucune redirection, aucun hôte provisoire, `workers_dev` false) | 2026-12-01 | `vars.PUBLIC_BASE_URL` = `https://app.hopbrief.com` dans `apps/server/wrangler.jsonc` ; déploiement : voir « Déploiement » ci-dessous |
| Résidence vérifiée : D1 (juridiction) | eu | 2026-12-01 | Preuve D1 ci-dessous (lecture API, avant les migrations distantes) ; confirmation du tableau de bord : contrôle humain de fin de phase |
| Résidence vérifiée : R2 (juridiction) | différé au jalon fichiers, aucune donnée en R2 en v1 ; rebinding avec jurisdiction eu à ce moment | 2026-12-01 | décision du porteur : aucun code v1 n'utilise R2 et l'activer exige un moyen de paiement (R2 non activé sur le compte, erreur API 10042) ; PLAT-04 tient car toutes les données v1 vivent dans la D1 en juridiction UE ; binding retiré de `wrangler.jsonc` (commit 5558847) |
| Résidence vérifiée : journaux | non persistés par le service : Workers Logs désactivés (observability.enabled false), aucun export Logpush, aucun consommateur de traces ; wrangler tail est un flux en direct que le service ne stocke pas ; la conservation éventuelle à l'intérieur de l'hébergeur, hors de ces fonctions, n'est pas évaluée | 2026-12-01 | `observability.enabled` false dans `apps/server/wrangler.jsonc` ; aucun Logpush ni consommateur de traces (à relire après le déploiement) |
| Lecture du critère 5 de la feuille de route (« journaux créés en juridiction UE » lu comme « journaux non persistés ») | Critère 5 (journaux) : « journaux non persistés » validé par le porteur le 2026-12-01 (plan 07, tâche 1) ; le porteur pourra activer des journaux plus tard (nouvelle planification) | 2026-12-01 | réponse du porteur : « journaux non persistés : validé », pour le début |
| KV OAuth | stockage mondial, aucune donnée personnelle : identifiant opaque du compte de spike, jetons hachés, enregistrements des applications clientes | 2026-12-01 | `apps/server/test/tracer.flow.test.ts`, « keeps every personal datum out of OAUTH_KV » (props strictes `{ userId, authorizedAt }` avec identifiant pseudonyme Better Auth ; métadonnées `{ v, client, domain?, surface }`) ; lecture « identifiant pseudonyme » à confirmer par le porteur avant le premier utilisateur externe |

### Déploiement et preuves (plan 07, exécution du 2026-12-01)

Authentification Cloudflare : clé globale du porteur injectée par le proxy de la session (aucun jeton d'API, aucune valeur écrite dans le dépôt). Compte `3d5acf231c884d2fe777171ac24b6e7a`.

Preuve D1 : jurisdiction=eu — source : API (`GET /accounts/{id}/d1/database/178b1f6a-069d-4a1f-8559-1e9278b9e640`, champ `result.jurisdiction`, lu juste après la création et avant toute migration distante)

```
create : wrangler d1 create relay-db --jurisdiction=eu -> « Successfully created DB 'relay-db' in region EEUR », exit 0
API    : success=True jurisdiction=eu
```

Preuve R2 : sans objet en v1. R2 est différé au jalon fichiers (décision du porteur, 2026-12-01) : le binding `CONTENT` est retiré de `wrangler.jsonc` et aucun seau n'existe. Le seau `relay-content` sera créé avec `--jurisdiction eu` et lié de nouveau à ce moment, avec sa preuve de juridiction machine.

Autres faits mesurés :

- KV `OAUTH_KV` créé : id `0447ad74dcea48f68f2a7bae63724cf1` (réécrit dans `apps/server/wrangler.jsonc`).
- Migrations distantes : `wrangler d1 migrations apply relay-db --remote` applique 0001 à 0007, toutes en succès ; `wrangler d1 migrations list relay-db --remote` répond « No migrations to apply! ».
- Hypothèse A8 : la base D1 de production accepte les déclencheurs de la migration 0006 ; `SELECT name FROM sqlite_master WHERE type = 'trigger'` renvoie `credit_ledger_no_delete` et `credit_ledger_no_update`. Rien à retirer.
- Secrets du Worker `relay` : `BETTER_AUTH_SECRET` (généré, jamais affiché), `VAULT_KEYRING` (généré par `gen-keyring.ts` et posé par tube, jamais affiché, aucune copie de sauvegarde : décision du porteur, les messages expirent après 30 jours, la perte rendrait seulement illisibles les messages en cours) et `RESEND_API_KEY` (posé par le porteur dans le tableau de bord), tous trois listés par `wrangler secret list` (noms seulement). Pas de `GOOGLE_CLIENT_SECRET` : connexion Google non activée, `GOOGLE_CLIENT_ID` vide, bouton masqué.
- Resend : domaine `hopbrief.com` Verified, région eu-west-1 (Irlande), envoi d'essai depuis `connexion@hopbrief.com` réussi ; `EMAIL_TRANSPORT` "resend", `EMAIL_FROM` « HopBrief <connexion@hopbrief.com> ».
- Bot Fight Mode : `GET /zones/54eee0226370eccc9c978493493f1822/bot_management` renvoie `fight_mode: False` (déjà désactivé, rien à modifier), `ai_bots_protection`, `content_bots_protection`, `crawler_protection` à `disabled` ; seuls des ensembles de règles gérés par défaut existent sur la zone, aucune règle personnalisée, aucun défi devant `/mcp`, `/token`, `/register`, `/.well-known/*`.
- Journaux : `observability.enabled` false dans `wrangler.jsonc`, aucun Logpush, aucun consommateur de traces ; `workers_dev` false.
- Outils de spike (`measure_text`, `markdown_image_probe`) laissés actifs pour la fenêtre de mesure du porteur (le plan 04-04 les protégera ensuite).

Déploiement (2026-12-01) :

- Le téléversement des ressources statiques par `wrangler deploy` (`POST /workers/assets/upload`, 401) a été bloqué : ce point d'API exige un JWT en en-tête `Authorization`, que le proxy réseau de la session ne transmet pas (il impose la clé globale en `X-Auth-Key`). Résolution : les fichiers statiques (feuille de style, polices, favicon) sont embarqués dans le Worker comme modules Data/Text (`apps/server/src/static-assets.ts`, commit `ef41b99`), la liaison `assets` est supprimée.
- Régression locale corrigée : la route de domaine personnalisé de production faisait réécrire Host et Origin vers `https://app.hopbrief.com` par `wrangler dev`, d'où des 403 sur chaque POST même origine en local et en CI depuis `3cf578b`. Correctif : bloc `dev` (port 8787, hôte `localhost:8787`, `upstream_protocol` http) dans `wrangler.jsonc`, commit `0a2e7c4` ; `smoke-local.sh` affiche de nouveau `SMOKE OK` puis `SMOKE PUBLIC OK`.
- Déployé par l'orchestrateur depuis un worktree propre au commit `0a2e7c4` avec `wrangler deploy` : version courante `cc993852-d472-4fc2-8197-1287ed1aebcc`, 3708.53 KiB (gzip 776.90 KiB), démarrage du Worker 350 ms. Liaisons : `OAUTH_KV`, `DB` (relay-db, UE) ; variables `PUBLIC_BASE_URL` `https://app.hopbrief.com`, `PRODUCT_NAME` HopBrief, `EMAIL_TRANSPORT` resend, `EMAIL_FROM` « HopBrief <connexion@hopbrief.com> », `GOOGLE_CLIENT_ID` vide ; déclencheurs : domaine personnalisé `app.hopbrief.com` et cron `17 * * * *`. Aucune liaison R2, aucune liaison `assets`.
- Aucun jumeau : l'adresse `workers.dev` du Worker répond 404 (`workers_dev` false) ; `PUBLIC_BASE_URL` n'a jamais reçu un autre hôte.
- Secrets présents (noms seulement) : `BETTER_AUTH_SECRET`, `VAULT_KEYRING`, `RESEND_API_KEY`.
- R2 : le porteur l'a entre-temps activé sur le compte (aucun seau, aucune liaison, aucun coût) ; le report au jalon fichiers reste la décision.
- Fumée publique, exécutée depuis le conteneur de l'exécuteur le 2026-12-01 (`node apps/server/scripts/smoke.ts --public https://app.hopbrief.com`, équivalent de `smoke -- --from-config`, qui lit la même base ; relancée par l'exécuteur après le déploiement) :

```
mode public
ok securite 451 ms
ok connexion-page 226 ms
ok installer 46 ms
ok unauthenticated-401 12 ms
ok discovery 40 ms
ok registration 170 ms
ok anonymous-authorize 30 ms
ok budgets 0 ms
SMOKE PUBLIC OK https://app.hopbrief.com
```

- Page sécurité : `https://app.hopbrief.com/securite` répond 200 et contient `CONFIDENTIALITY_STATEMENT_FR` mot pour mot (vérifié par comparaison avec la constante de `@relay/shared`), sans l'expression « bout en bout ».

### Phase 2 : compte et connecteur (mesures sur de vrais comptes, à remplir par le porteur)

Contrôles de fin de phase, tous en attente. Pour chaque ligne : passé / échoué, date et heure.

| Contrôle | Web Free | Web payant | Desktop | Mobile | Claude Code | Date et heure | Remarques |
|----------|----------|------------|---------|--------|-------------|---------------|-----------|
| La page de consentement nomme le compte (nom et adresse) | | | | | | | |
| `whoami` répond avec le nom et l'adresse | | | | | | | |
| `ping` répond 24 h plus tard et après redémarrage du navigateur puis de l'app, sans reconnexion | | | | | | | |
| Retrait d'un accès sur `/appareils` : la demande d'outil suivante exige une reconnexion, les autres Claudes continuent | | | | | | | |
| Nombre réel d'étapes d'installation, libellés des boutons et texte d'avertissement, à comparer à `INSTALL_STEPS` et à ses textes [À CONFIRMER] (`apps/server/src/pages/installer.tsx`) | | | | | | | |
| Une surface a-t-elle utilisé le document CIMD confidentiel (recherche 02, A7) ? | | | | | | | |
| Deux renouvellements simultanés ont-ils forcé une reconnexion (recherche 02, Pitfall 8) ? | | | | | | | |

Décisions qui reviennent au porteur : durées de connexion (recherche 02 A2 : 3 600 s, 90 jours glissants, 365 jours au plus) ; lecture « identifiant pseudonyme dans le stockage mondial des connexions » ; offre payante de Resend avant le lancement public ; publication de l'écran de consentement Google si Google est activé un jour ; phrase sur le stockage des adresses et des noms en base UE à ajouter ou non à `/securite`.

### Contrôles humains de fin de phase en attente (rien n'a été fait par l'exécuteur)

1. Surfaces et installation (tableaux 1 et 2) : lien d'installation ci-dessus, compte Free neuf puis compte payant, app mobile, Claude Desktop, Claude Code.
2. Fidélité des arguments à 5 000, 20 000 et 50 000 caractères (tableau 3).
3. Préremplissage `claude.ai/new?q=` et synchronisation mobile (tableaux 4 et 5).
4. Images Markdown et session à 1 h et au redémarrage (tableaux 6 et 7).
5. Phase 2 sur de vrais comptes (tableau ci-dessus), dont les 24 h de durabilité.
6. Envoi du courriel à `mcp-review@anthropic.com` (brouillon `ANTHROPIC-EMAIL-DRAFT.md`, date au tableau 9) et lecture de la juridiction affichée par le tableau de bord pour `relay-db` et `relay-content` (écrire « juridiction : EU (tableau de bord) » dans le journal).
7. Phase 3 (déploiement) : envoi d'un brief de test entre deux comptes, ouverture depuis un téléphone, ligne `vault_rewrap` à la minute 17 dans `wrangler tail` (`rewrapped` 0, `remaining` 0, `orphaned` 0), voir `03-VAULT-RUNBOOK.md` section 1, étape 5.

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
