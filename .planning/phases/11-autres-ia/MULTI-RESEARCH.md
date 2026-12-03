# Phase 11 — Autres IA — Relevé des surfaces MCP (MULTI-01)

**Relevé du :** 2026-12-03 (sources consultées ce jour)
**Auteur :** délégué de recherche et de planification de la phase 11 (consigne permanente du porteur « finis tout » : les options recommandées sont les décisions)
**Code lu :** `58b2066` (phase 10 exécutée, en vérification)
**Statut :** livrable MULTI-01, premier livrable de la phase 11

## Niveaux de confiance

| Niveau | Sens |
|--------|------|
| HIGH | page officielle de l'éditeur, datée ou consultée ce jour, sans contradiction avec une autre page officielle |
| MEDIUM | page officielle sans date, ou deux pages officielles partiellement divergentes, ou fait officiel complété par une inférence explicite |
| LOW | source tierce, forum, ou page officielle muette sur le point (marqué « inconnu ») |

« Inconnu » veut dire : aucune source officielle trouvée. Rien n'est supposé sans source ; chaque inconnu devient un contrôle porteur sur compte réel (WINDOWS.md, plan 11-07).

## 0. Résumé exécutif

| Surface | Serveur MCP distant aujourd'hui | Retenue en phase 11 | Pourquoi (en une ligne) |
|---------|------------------------------|---------------------|-------------------------|
| **ChatGPT** (web) | Oui, « custom MCP server » / developer mode, OAuth 2.1 avec CIMD ou DCR | **Oui — plans Business, Enterprise, Edu** (web) | OAuth par utilisateur compatible tel quel avec le serveur d'autorisation de HopBrief ; confirmation des actions d'écriture par défaut ; `readOnlyHint` respecté. Pro : lecture seule, or `open_message` est une écriture, donc la lecture d'un brief est impossible : non pris en charge. Plus : non documenté. |
| **Le Chat / Mistral Vibe (Work)** | Oui, « Custom MCP Connector », OAuth 2.1 avec DCR | **Oui — tous les plans annoncés, y compris Free** (ajout par l'administrateur, qui est le titulaire du compte sur Free, Pro et Student) | OAuth par utilisateur par DCR, compatible tel quel ; approbation par appel, fonction par fonction, sauf « Toujours autoriser ». Confiance MEDIUM : pas d'URI de redirection documentée, pas de limites documentées, renommage récent en Vibe. |
| **Microsoft Copilot** | Oui, mais seulement côté entreprise : agents Copilot Studio, plugins Microsoft 365 Copilot, connecteurs fédérés M365 | **Non** | Aucun chemin en libre-service pour une personne : un créateur d'agent Copilot Studio ou un administrateur du locataire Microsoft 365 (Teams Developer Portal, centre d'administration) doit enregistrer le serveur ; licence Microsoft 365 Copilot ou Copilot Studio. Aucune page pour l'application Copilot grand public. À rouvrir avec l'espace équipe (phases 12 et 15). |
| **Google Gemini** | Application Gemini : oui (« Custom apps », DCR) mais **États-Unis seulement, anglais seulement, 18 ans et plus, compte personnel** ; Gemini Enterprise : magasin de données MCP configuré par un administrateur, identifiants client saisis à la main ; Gemini CLI : oui (terminal) | **Non** | La cible de HopBrief (founders francophones) est exclue par la restriction géographique et linguistique ; Gemini Enterprise exige un enregistrement client statique par un administrateur Google Cloud ; Gemini CLI est un outil de terminal hors cible. Exigence divergente sur la rotation des jetons de rafraîchissement (voir §4.5). |

**Conclusion :** la phase 11 prend en charge **ChatGPT (Business, Enterprise, Edu, sur le web)** et **Le Chat (Mistral Vibe Work)**. Les invariants I1 à I6 sont tous appliqués **côté serveur** et ne dépendent d'aucune propriété du client : porte d'acceptation sur le web (I2), enveloppe non fiable produite par le serveur (I3), taint et garde de sortie au niveau du **compte** et non de la connexion (I4, `read_taint` est indexé par `user_id`), journaux (I5), aucune action à la réception (I6). La confirmation que l'assistant affiche avant un appel d'outil reste une **défense en profondeur**, comme pour Claude ; la libération d'un envoi retenu reste la confirmation web `/confirmer/:id`, quel que soit l'assistant.

## 1. Ce que HopBrief exige d'une surface (grille d'évaluation)

| Exigence | Pourquoi | Comment HopBrief l'obtient aujourd'hui (code lu) |
|----------|----------|--------------------------------------------------|
| E1 Serveur MCP distant en Streamable HTTP, sur l'URL inchangée `https://app.hopbrief.com/mcp` | Contrainte de la phase (URL du connecteur inchangée) | `src/oauth.ts` (`apiRoute: "/mcp"`), `src/mcp/handler.ts` (SDK v2, posture par défaut `legacy: 'stateless'` : les clients qui ouvrent par `initialize` sont servis) |
| E2 OAuth par utilisateur (jamais de clé statique partagée ni d'accès sans authentification) | Un compte HopBrief = une personne ; les contacts validés (I1) supposent une identité | `@cloudflare/workers-oauth-provider` 1.4.0 : CIMD + DCR + PKCE S256 + RFC 8414 / 9728 / 8707 + rotation des jetons ; page de consentement `src/authorize.tsx` |
| E3 Le client affiche ou permet une confirmation avant un appel d'écriture | Défense en profondeur avant la garde de sortie serveur | annotations `readOnlyHint` / `destructiveHint` sur les 13 outils (`test/tool-surface.golden.json`) |
| E4 Le résultat d'outil arrive en texte au modèle | L'enveloppe non fiable est dans `content` texte, jamais dans `structuredContent` (I3) | `src/mcp/tools/open-message.ts` |
| E5 Pages de résultat ≤ 40 000 caractères tenues par le client | Lecture paginée (`PAGE_MAX_CHARS` = 40 000, `PAGE_MAX_BYTES` = 48 000) | `src/read/paginate.ts` |
| E6 Pas d'en-tête `Origin` de navigateur sur `/mcp` | `originValidationResponse` refuse un `Origin` étranger (protection DNS rebinding) ; un `Origin` absent passe | `src/mcp/handler.ts` |
| E7 Utilisable par un non-technique, sans terminal | Contrainte UX du projet | — |

## 2. ChatGPT (OpenAI)

### 2.1 Prise en charge et plans

| Point | Fait | Source | Confiance |
|-------|------|--------|-----------|
| Serveurs MCP distants | Oui : « Add custom MCP server » depuis la page des plugins ; transports SSE et HTTP en flux | developers.openai.com/api/docs/guides/developer-mode (consulté 2026-12-03) | HIGH |
| Plans avec MCP complet (lecture et écriture) | Business, Enterprise, Edu, sur le web : « Full MCP is only available to Business and Enterprise/Edu users, currently » | help.openai.com/en/articles/12584461 (mis à jour le jour de la consultation) | HIGH |
| Pro | Connexion possible, permissions « read/fetch » seulement | même article | HIGH |
| Plus, Free, Go | Non mentionnés dans l'article d'aide ; la page développeur citait autrefois Plus ; des sources tierces se contredisent | article d'aide (muet), sources tierces | LOW (inconnu) |
| Qui ajoute le connecteur | Business : administrateurs et propriétaires seulement (permission « Create plugins with MCPs ») ; Enterprise / Edu : administrateurs et propriétaires, plus les membres autorisés par RBAC ; publication par l'administrateur | article d'aide 12584461 | HIGH |
| Plateforme | Web seulement pour les connexions MCP personnalisées ; pas de serveur local direct (tunnel « Secure MCP Tunnel ») | article d'aide 12584461 | HIGH (création) ; LOW (usage sur mobile : inconnu) |

**Conséquence pour HopBrief :** l'outil `open_message` porte `readOnlyHint: false` (il écrit la marque de transmission et pose le taint, c'est honnête et non négociable). Un compte Pro « read/fetch » ne peut donc pas lire un brief : **Pro n'est pas pris en charge**. Seuls Business, Enterprise et Edu le sont. Plus n'est pas promis tant qu'un compte réel ne l'a pas montré (contrôle porteur).

### 2.2 Installation par l'utilisateur

1. Plugins (ancien « Connectors ») → « + » → « Add custom MCP server ».
2. Nom, description facultative, **Server URL** `https://app.hopbrief.com/mcp`.
3. Authentification : OAuth.
4. Lecture de l'avertissement de risque, « Create as a plugin », puis installation du plugin avant usage dans une conversation.

Source : page développeur developer-mode (HIGH). Les libellés exacts de l'interface évoluent (le changelog cite « ChatGPT Plugins ») : la page d'installation HopBrief les marque `[À CONFIRMER]` jusqu'au contrôle porteur.

### 2.3 OAuth

| Point | Fait | Source | Confiance |
|-------|------|--------|-----------|
| CIMD | Pris en charge : `client_id` = `https://chatgpt.com/oauth/client.json` (stable) ou `https://chatgpt.com/oauth/{callback_id}/client.json` ; méthodes `none` (client public + PKCE) et `private_key_jwt` ; le serveur doit annoncer `client_id_metadata_document_supported: true` | developers.openai.com/apps-sdk/build/auth | HIGH |
| DCR | Pris en charge si `registration_endpoint` est annoncé ; un enregistrement par connexion de serveur, `client_id` réutilisé | même page | HIGH |
| Choix CIMD / DCR | CIMD préféré quand il est offert, mais le créateur du plugin peut choisir DCR | même page | HIGH |
| URI de redirection | Stable `https://chatgpt.com/connector_platform_oauth_redirect` **si** le serveur d'autorisation gère l'identification de l'émetteur RFC 9207 et que les métadonnées de ressource et d'autorisation désignent le même serveur ; sinon `https://chatgpt.com/connector/oauth/{callback_id}` | même page ; changelog plugins du 2026-08-21 | HIGH |
| PKCE | S256 obligatoire ; `code_challenge_methods_supported` doit contenir `S256` | page auth | HIGH |
| Indicateur de ressource | `resource=<URL du serveur MCP>` envoyé à l'autorisation et au jeton | page auth | HIGH |
| Métadonnées RFC 9728 | `/.well-known/oauth-protected-resource` ou en-tête `WWW-Authenticate` sur 401 ; `resource` et `authorization_servers` requis | page auth | HIGH |
| Portées | Les portées annoncées dans `scopes_supported` sont demandées par défaut ; `offline_access` doit être annoncé pour obtenir un jeton de rafraîchissement, sinon reconnexions | page auth ; article d'aide 12584461 | HIGH |
| mTLS | ChatGPT présente un certificat client OpenAI (facultatif à vérifier côté serveur) | page auth | HIGH |
| Plages IP | Publiées dans `https://openai.com/chatgpt-connectors.json` ; une liste d'adresses n'authentifie pas un utilisateur | developers.openai.com/api/docs/guides/ip-addresses | HIGH |
| Incident signalé | Un document CIMD qui ne liste que l'URI à `callback_id` alors que ChatGPT redirige vers l'URI stable donne `invalid_request` | forum communautaire OpenAI | LOW |

**Confrontation avec HopBrief (code lu à `58b2066`) :**
- Les métadonnées d'autorisation annoncent déjà `client_id_metadata_document_supported`, `registration_endpoint`, `code_challenge_methods_supported: ["S256"]`, `offline_access` et `authorization_response_iss_parameter_supported: true` (bibliothèque, ligne `authorization_response_iss_parameter_supported` de `oauth-provider.js`) ; la redirection de succès porte `iss` (ligne `redirectUrl.searchParams.set("iss", …)`). **L'URI stable devrait donc s'appliquer** (MEDIUM : à prouver par un test local et par le compte réel).
- La comparaison des URI est exacte pour les hôtes non loopback ; il n'existe **aucune liste blanche d'URI de redirection** dans le code HopBrief : un client CIMD ou DCR déclare les siennes et la bibliothèque les valide. **Aucune nouvelle URI n'a à être ajoutée dans `wrangler.jsonc`.**
- La récupération du document CIMD `https://chatgpt.com/oauth/client.json` part du Worker (drapeau `global_fetch_strictly_public`). Si le site de ChatGPT bloque cette requête (protection anti-robot), la page affiche « Cette application n'a pas pu être vérifiée » ; le repli documenté est le choix DCR par le créateur du plugin. **Inconnu** : contrôle porteur.

### 2.4 Transport, protocole, limites

| Point | Fait | Source | Confiance |
|-------|------|--------|-----------|
| Transport | SSE et HTTP en flux | developer-mode | HIGH |
| Révision du protocole | Aucune page OpenAI ne dit si ChatGPT négocie la révision 2026-07-28 ; un fil de forum décrit une poignée de main `initialize` puis des `tools/call` | forum | LOW. Sans effet : HopBrief sert les deux époques |
| Taille d'un résultat d'outil | Non documentée officiellement ; des développeurs signalent une troncature « to fit the tool response budget » | forum | LOW (inconnu) |
| Durée d'un appel | Non documentée ; rapports de coupure vers 60 s | forum | LOW. Les outils HopBrief répondent en quelques centaines de millisecondes |
| Instructions de serveur | Les 512 premiers caractères de `instructions` comptent | developer-mode | HIGH. HopBrief n'envoie aucun champ `instructions` |

### 2.5 Confirmation et contenu non fiable

| Point | Fait | Source | Confiance |
|-------|------|--------|-----------|
| Confirmation des écritures | Les actions d'écriture demandent une confirmation par défaut ; ChatGPT respecte `readOnlyHint` et traite tout outil sans cette annotation comme une écriture | developer-mode | HIGH |
| « Se souvenir » | L'utilisateur peut mémoriser approuver / refuser pour un outil **dans une conversation** ; nouvelle demande dans une nouvelle conversation | developer-mode | HIGH |
| Réglages de permission | Depuis le 2026-06-12, l'utilisateur choisit quand une application demande la permission (dont « before making changes ») ; les administrateurs Business / Enterprise fixent les valeurs par défaut | changelog plugins 2026-06-12 | HIGH |
| Actions risquées | Certaines actions jugées très risquées peuvent être bloquées au lieu d'être proposées | article d'aide 12584461 | HIGH |
| Injection | Avertissement « Elevated risk » ; un serveur non fiable peut « trick ChatGPT into misusing tools » | developer-mode | HIGH |
| Lockdown Mode | Option qui coupe l'étape d'exfiltration (bloque l'accès en direct aux connecteurs et leurs écritures) ; ne garantit pas l'absence de fuite | help.openai.com/en/articles/20001061 ; annonce du 2026-02-13, extension aux comptes personnels le 2026-06-04 | HIGH |
| Traitement du contenu d'outil | Aucune page ne dit que ChatGPT étiquette lui-même le résultat d'un outil comme non fiable | — | inconnu |

**Conséquence :** la confirmation ChatGPT de chaque écriture (y compris `open_message`, puisqu'il n'est pas en lecture seule) est une défense en profondeur. La garde de sortie de HopBrief retient tout envoi après une lecture et ne le libère que sur `/confirmer/:id` (I4) : cette protection ne dépend pas de ChatGPT. La page d'installation ChatGPT recommande de **ne pas mémoriser l'approbation** des outils d'envoi et de laisser « before making changes ».

### 2.6 Revue, annuaire, réseau

- Un connecteur personnalisé n'exige aucune revue ; une publication dans l'annuaire d'applications ChatGPT est un autre chemin, hors phase.
- Origine réseau : plages de `chatgpt-connectors.json`. Aucun pare-feu devant `/mcp` (contrainte héritée) : rien à changer.
- Inconnu : ChatGPT envoie-t-il un en-tête `Origin` sur `/mcp` ? S'il le faisait, `originValidationResponse` répondrait 403 (E6). Contrôle porteur ; le serveur garde la protection en l'état.

## 3. Le Chat — Mistral Vibe (mode Work)

### 3.1 Prise en charge et plans

| Point | Fait | Source | Confiance |
|-------|------|--------|-----------|
| Serveurs MCP distants | Oui : « Custom MCP Connector » vers « any remote MCP server » | docs.mistral.ai/le-chat/knowledge-integrations/connectors/mcp-connectors ; docs.mistral.ai/vibe/work/connectors/mcp-connectors ; mistral.ai/news/le-chat-mcp-connectors-memories (2025-09-02) | HIGH |
| Plans | Connecteurs disponibles « sur le plan Free » à l'annonce de 2025-09-02 ; la documentation indique que sur Free, Pro et Student le titulaire du compte est administrateur par défaut | annonce 2025-09-02 ; docs Mistral | MEDIUM (la page tarifs de 2026 marque les connecteurs personnalisés « beta » sans répartition lisible par plan) |
| Qui ajoute | Un administrateur (le titulaire sur Free / Pro / Student ; l'administrateur de l'organisation sur Team / Enterprise) | docs Mistral | HIGH |
| Renommage | Le Chat est devenu « Vibe » (modes Work, Code, Chat) fin mai 2026 ; les connecteurs vivent dans Work ; le mode Chat doit disparaître | note de version Mistral du 2026-05-28 (vue via recherche, page 404 à la consultation directe) | MEDIUM |
| Mobile | L'annonce de 2025 dit que les connecteurs marchent sur le web et les applications mobiles, sans détail | annonce 2025-09-02 | LOW |

### 3.2 Installation

Connecteurs → « + Add Connector » → onglet « Custom MCP Connector » → nom, URL du serveur, description facultative → « Connect » ; la méthode d'authentification est détectée depuis l'URL ; suivre la connexion. Source : docs Mistral (HIGH). Libellés français de l'interface : `[À CONFIRMER]`.

### 3.3 OAuth

| Point | Fait | Source | Confiance |
|-------|------|--------|-----------|
| Méthodes | Aucune authentification ; Bearer ou Basic ; **OAuth 2.1 avec enregistrement dynamique (DCR)** et écran de consentement | docs Mistral | HIGH |
| CIMD | Non mentionné | docs Mistral | inconnu (sans effet : DCR suffit) |
| Découverte | Le serveur doit répondre 401 avec `WWW-Authenticate` et répondre correctement à `initialize` | docs Mistral (dépannage) | HIGH |
| URI de redirection | Non documentée pour Le Chat ; un fournisseur tiers liste `https://callback.mistral.ai/v1/integrations_auth/oauth2_callback` | kb.pigment.com (tiers) | LOW |
| Incident signalé | Si Le Chat demande un jeton Bearer au lieu d'OAuth, supprimer puis recréer le connecteur | guide Dataddo (tiers) | LOW |

**Confrontation avec HopBrief :** DCR est ouvert (`clientRegistrationEndpoint: "/register"`), les URI de redirection sont celles que le client enregistre ; aucune liste blanche à étendre. La bibliothèque délivre aussi un secret client si le client le demande (`client_secret_basic` / `client_secret_post`). Inconnu : Le Chat envoie-t-il un paramètre `scope` ? S'il n'en envoie pas, la subvention ne porterait aucune portée et `/mcp` exigerait `mcp:tools` (403). **Décision de planification : une demande sans portée accordable reçoit `mcp:tools` par défaut** (RFC 6749 §3.3 permet au serveur d'accorder une portée par défaut ; la bibliothèque l'autorise : « `scope` is what the user approved: fewer or more than the client requested »).

### 3.4 Transport, limites

- Streamable HTTP « standard actuel » ; HTTPS avec certificat valide ; réponse à `initialize` (donc époque 2025, servie par HopBrief). HIGH.
- Fonctions non gérées par les connecteurs personnalisés : découverte dynamique d'outils, ressources, modèles de prompts. HIGH. HopBrief n'en utilise aucune.
- Limites de taille et de durée : non documentées. Inconnu.

### 3.5 Confirmation et contenu non fiable

| Point | Fait | Source | Confiance |
|-------|------|--------|-----------|
| Approbation | Chaque utilisateur règle, fonction par fonction (Connecteurs → Mes connecteurs → Fonctions), soit une demande à chaque appel, soit « Toujours autoriser » ; Mistral recommande l'approbation manuelle pour les fonctions d'écriture | docs Mistral | HIGH |
| Lecture / écriture | Les fonctions sont classées lecture (risque faible) ou écriture (risque élevé) ; la page ne cite pas `readOnlyHint` | docs Mistral | MEDIUM (inférence : la classification suit vraisemblablement les annotations ; inconnu) |
| Contrôle administrateur | Activer / désactiver chaque outil pour l'organisation ou l'espace de travail (2026-06-24) | mistral.ai/fr/news/more-control-over-connectors | HIGH |
| Injection | Mistral avertit : vérifier chaque serveur, surveiller les changements d'outils, se protéger des injections de prompt | docs Mistral | HIGH |

**Conséquence :** même posture que Claude : la confirmation du client est une défense en profondeur, la garde de sortie serveur reste la libération. La page d'installation Le Chat recommande de laisser les fonctions d'envoi sur « demander à chaque appel ».

## 4. Microsoft Copilot

### 4.1 Copilot Studio (agents)

| Point | Fait | Source | Confiance |
|-------|------|--------|-----------|
| MCP distant | Oui, assistant d'ajout MCP ; transport Streamable seulement (SSE retiré après août 2025) | learn.microsoft.com/microsoft-copilot-studio/mcp-add-existing-server-to-agent (ms.date 2026-11-18) | HIGH |
| Authentification | Aucune ; clé d'API (fournie par l'utilisateur de l'agent, en en-tête ou en paramètre d'URL) ; OAuth 2.0 « Dynamic discovery » (DCR + découverte), « Dynamic » ou « Manual » ; OAuth = chaque utilisateur se connecte | même page | HIGH |
| Qui | Un **créateur d'agent** dans un environnement Copilot Studio ; soumis aux stratégies de données Power Platform | même page | HIGH |
| Confirmation | Feuille de route : les créateurs peuvent exiger une approbation humaine avant certains outils ; détails non documentés | mc.merill.net/message/RM570434 (miroir de feuille de route) | LOW |

### 4.2 Plugins Microsoft 365 Copilot et connecteurs fédérés

| Point | Fait | Source | Confiance |
|-------|------|--------|-----------|
| Plugin MCP | Déclaré dans le manifeste d'application Microsoft 365 (`agentConnectors`), autorisation `OAuthPluginVault`, `DynamicClientRegistration`, `ApiKeyPluginVault`… ; URI de redirection `https://teams.microsoft.com/api/platform/v1.0/oAuthRedirect` ; déploiement dans un locataire de test puis approbation administrateur | learn.microsoft.com/plugins/configure-plugin-mcp-servers (ms.date 2026-12-02) | HIGH |
| Confirmation | Par outil ; `readOnlyHint: true` évite la confirmation après la première demande | learn.microsoft.com/plugins/plugin-confirmation-prompts | MEDIUM (vu via recherche) |
| Connecteur fédéré | Créé par un administrateur général ou IA dans le centre d'administration Microsoft 365, après enregistrement OAuth dans Teams Developer Portal (identifiant et secret client, PKCE facultatif) ; licence Microsoft 365 Copilot par utilisateur | learn.microsoft.com/.../set-up-custom-federated-connectors (ms.date 2026-10-19) | HIGH |
| DCR sans secret | Une version antérieure de la doc plugins indiquait que DCR sans secret client n'était pas pris en charge | recherche (pages plugin-authentication-dynamic-client-registration) | LOW (la bibliothèque HopBrief sait délivrer un secret si le client le demande) |

### 4.3 Copilot grand public (copilot.microsoft.com, application Windows)

Aucune page officielle trouvée pour l'ajout d'un serveur MCP personnalisé avec un compte Microsoft personnel. **Inconnu**, traité comme non pris en charge.

### 4.4 Conclusion Copilot

**Non pris en charge en phase 11.** Techniquement, Copilot Studio (« Dynamic discovery ») est compatible avec le serveur d'autorisation de HopBrief. Mais aucune personne ne peut l'ajouter seule : il faut un créateur d'agent ou un administrateur de locataire, des licences Microsoft 365 Copilot ou Copilot Studio, et un enregistrement dans Teams Developer Portal. Cela contredit la contrainte UX (non-technique, quelques clics) et rend le test réel dépendant d'un locataire Microsoft 365 que le porteur n'a pas. **Ce qu'il faudrait :** un locataire Microsoft 365 avec licence Copilot, un guide administrateur (phase 12 ou 15, « espace équipe »), la vérification de la confirmation par outil dans Copilot Studio, et la décision sur l'URI `teams.microsoft.com` (aucune liste blanche n'est nécessaire côté HopBrief, DCR l'enregistre).

## 5. Google Gemini

### 5.1 Application Gemini (« Custom apps »)

| Point | Fait | Source | Confiance |
|-------|------|--------|-----------|
| MCP distant | Oui : Paramètres → Connected Apps → « Custom apps » → URL du serveur MCP ; marche ensuite sur le web et le mobile | support.google.com/gemini/answer/17209137 | HIGH |
| Éligibilité | **18 ans et plus, aux États-Unis, compte Google personnel** (pas de compte professionnel ni scolaire), **anglais seulement**, historique activé | même page | HIGH |
| Authentification | DCR pris en charge ; sinon identifiants saisis à la main (« Advanced features ») | même page | HIGH |
| Confirmation | Gemini demande une confirmation manuelle pour toute action d'écriture | même page | HIGH |
| Données | « Gemini may share data from your chats and other sources » avec l'application | même page | HIGH |
| Exigences OAuth (applications publiées) | Redirections `oauth-redirect.googleusercontent.com` (et variantes sandbox / test) ; DCR obligatoire (CIMD ne remplace pas) ; PKCE ; jetons de rafraîchissement **non tournants** (« return … the same refresh token. Do not rotate it ») | developers.google.com/connected-apps/mcp/oauth (mis à jour 2026-09-14) | HIGH pour les applications publiées ; LOW pour savoir si cela s'applique aux « Custom apps » |

### 5.2 Gemini Enterprise

Magasin de données « custom MCP server » : Streamable HTTP seulement, IPv4 seulement ; OAuth 2.0 avec **identifiant et secret client saisis à la main** (pas de DCR ni de CIMD mentionnés), URI `https://vertexaisearch.cloud.google.com/oauth-redirect` ; outils désactivés par défaut ; confirmation par défaut de toute action, sauf outils `readOnlyHint` ; stratégie d'organisation à lever par un administrateur. Source : docs.cloud.google.com/gemini/enterprise/docs/connectors/custom-mcp-server/set-up-custom-mcp-server (HIGH, non datée).

### 5.3 Gemini CLI

Serveurs distants par `httpUrl`, OAuth avec découverte et DCR, redirection loopback. Sources : miroirs de la doc officielle et page de compatibilité tierce (MEDIUM). Outil de terminal : hors cible (E7).

### 5.4 Conclusion Gemini

**Non pris en charge en phase 11.** L'application Gemini exclut la cible (France, français) et le porteur ne peut pas la tester ; Gemini Enterprise exige un client statique enregistré par un administrateur Google Cloud (HopBrief n'émet pas de client statique, et en émettre un par organisation serait une clé partagée à gérer) ; Gemini CLI est hors cible. Divergence notée : la rotation des jetons de rafraîchissement de HopBrief (conformité Claude) s'oppose à l'exigence « ne pas tourner » des applications publiées Gemini ; elle ne doit pas être affaiblie pour Gemini. **Ce qu'il faudrait :** ouverture de « Custom apps » à la France et au français, vérification sur compte réel que la rotation est acceptée, et décision explicite sur Gemini CLI (comme Claude Code, possible pour les utilisateurs techniques, sans promesse).

## 6. Synthèse par exigence (surfaces retenues)

| Exigence | ChatGPT (Business / Enterprise / Edu) | Le Chat (Vibe Work) |
|----------|---------------------------------------|---------------------|
| E1 Streamable HTTP, URL inchangée | Oui (HIGH) | Oui (HIGH) |
| E2 OAuth par utilisateur | CIMD ou DCR, PKCE S256, `resource`, RFC 9207 pour l'URI stable (HIGH) ; aucune nouvelle URI à configurer côté HopBrief | DCR, PKCE (HIGH) ; portée envoyée ou non : inconnu → portée par défaut `mcp:tools` |
| E3 Confirmation des écritures | Par défaut, `readOnlyHint` respecté, mémorisation par conversation possible (HIGH) | Par appel et par fonction, « Toujours autoriser » possible (HIGH) |
| E4 Résultat texte au modèle | Oui (le texte `content` est pris en compte) ; traitement non fiable du client : inconnu | Idem : inconnu |
| E5 Pages ≤ 40 000 caractères | Budget non documenté, troncature signalée (LOW) → contrôle porteur sur un brief de trois pages | Non documenté → contrôle porteur |
| E6 Pas d'`Origin` de navigateur | Inconnu → contrôle porteur | Inconnu → contrôle porteur |
| E7 Sans terminal | Oui, mais réservé à l'administrateur ou au propriétaire sur Business | Oui ; sur Free / Pro le titulaire est administrateur |

## 7. Décisions qui découlent du relevé (reprises dans 11-CONTEXT.md)

1. Surfaces prises en charge : ChatGPT (Business, Enterprise, Edu, web) et Le Chat (Vibe Work). Copilot et Gemini : non, avec la liste de ce qu'il faudrait (§4.4, §5.4).
2. Aucune nouvelle URI de redirection n'est à ajouter dans la configuration : la bibliothèque accepte les URI déclarées par le client (CIMD ou DCR). `wrangler.jsonc` reste inchangé ; aucune étape de déploiement propre à la phase hors de la publication du code.
3. Aucun mode d'authentification nouveau : ni clé statique, ni accès anonyme, ni client statique par organisation (refusés : non personnels, ou clé partagée).
4. Une demande d'autorisation sans portée accordable reçoit `mcp:tools` (le comportement de Claude, qui envoie ses portées, ne change pas).
5. La surface d'outils est la même pour tous les assistants et reste octet pour octet celle de la phase 10 (goldens inchangés) : aucune branche de sécurité ne dépend de l'assistant.
6. L'assistant d'une connexion est déduit de faits vérifiés par la bibliothèque (hôte de redirection, domaine CIMD), jamais du nom déclaré par le client ; il ne sert qu'aux libellés.
7. Toutes les inconnues deviennent des contrôles porteur sur comptes réels (plan 11-07, WINDOWS.md).

## Sources

- OpenAI — ChatGPT Developer mode : https://developers.openai.com/api/docs/guides/developer-mode
- OpenAI — Developer mode and MCP apps in ChatGPT (aide) : https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt
- OpenAI — Apps SDK, authentication : https://developers.openai.com/apps-sdk/build/auth
- OpenAI — Plugins changelog (2026-08-21 stable callbacks, 2026-06-12 permission controls) : https://developers.openai.com/plugins/changelog
- OpenAI — IP addresses : https://developers.openai.com/api/docs/guides/ip-addresses
- OpenAI — Lockdown mode : https://help.openai.com/en/articles/20001061-lockdown-mode
- Forum OpenAI (LOW) : https://community.openai.com/t/tool-response-truncation-on-mcp-connector-responses-that-previously-worked/1383071 ; https://community.openai.com/t/chatgpt-plugin-submission-cimd-json-is-missing-redirect-uri-needed/1397623
- Mistral — MCP Connectors (Le Chat) : https://docs.mistral.ai/le-chat/knowledge-integrations/connectors/mcp-connectors
- Mistral — MCP Connectors (Vibe Work) : https://docs.mistral.ai/vibe/work/connectors/mcp-connectors
- Mistral — Le Chat MCP connectors (2025-09-02) : https://mistral.ai/news/le-chat-mcp-connectors-memories
- Mistral — Plus de contrôle sur les connecteurs (2026-06-24) : https://mistral.ai/fr/news/more-control-over-connectors/
- Pigment (tiers, LOW) : https://kb.pigment.com/docs/connect-to-ai-platforms
- Microsoft — Copilot Studio, connect an existing MCP server : https://learn.microsoft.com/microsoft-copilot-studio/mcp-add-existing-server-to-agent
- Microsoft — Configure remote MCP servers for Microsoft 365 Copilot plugins : https://learn.microsoft.com/plugins/configure-plugin-mcp-servers
- Microsoft — Set up custom federated connectors : https://learn.microsoft.com/en-us/microsoft-365/copilot/connectors/set-up-custom-federated-connectors
- Microsoft — Confirmation prompts for MCP and API plugins : https://learn.microsoft.com/en-au/plugins/plugin-confirmation-prompts
- Google — Gemini Apps, custom apps : https://support.google.com/gemini/answer/17209137
- Google — Connected apps MCP OAuth 2.1 implementation guide : https://developers.google.com/connected-apps/mcp/oauth
- Google — Gemini Enterprise custom MCP server data store : https://docs.cloud.google.com/gemini/enterprise/docs/connectors/custom-mcp-server/set-up-custom-mcp-server
- Code HopBrief lu : `apps/server/src/oauth.ts`, `src/authorize.tsx`, `src/auth/account.ts`, `src/mcp/handler.ts`, `src/core/policy/egress.ts` (`readTaint`), `src/read/paginate.ts`, `node_modules/@cloudflare/workers-oauth-provider/dist/oauth-provider.js` (1.4.0)
