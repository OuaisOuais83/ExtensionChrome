# Recherche : partage de skills entre contacts

**Projet :** HopBrief
**Demande du porteur (2026-12-01) :** « le partage de skill est ultra important, il faudra le faire dans le MCP »
**Question :** comment un utilisateur peut-il dire « envoie ma skill X à Paul » et faire arriver cette skill dans le Claude de Paul ?
**Recherche faite le :** 2026-12-01
**Mode :** écosystème + faisabilité
**Confiance globale :** MEDIUM sur les faits de plateforme (pages officielles lues le jour même), HIGH sur ce qui a été vérifié dans le dépôt (SDK installé), LOW sur le comportement réel de claude.ai avec un connecteur custom qui sert des skills (rien d'officiel, à mesurer)

> **Lecture des niveaux de confiance.** Le seam `classify-confidence` de GSD renvoie LOW pour toute source `websearch` / `webfetch`, même recoupée. Ce document garde la convention des autres fichiers de `.planning/research/` : **MEDIUM** = lu mot à mot aujourd'hui sur une page officielle Anthropic ou modelcontextprotocol.io ; **HIGH** = vérifié dans ce dépôt (fichiers de `node_modules`, code) ; **LOW** = source unique, tierce, ou contradiction entre deux pages officielles. « Inférence » = raisonnement de conception, à valider par un essai réel. Rien de ce qui touche à la plateforme Claude n'est HIGH : tout peut changer sans préavis, et une partie est en bêta publique.

---

## Verdict en huit lignes

1. **Une skill n'est pas un brief : c'est du code d'instructions persistant.** Une fois activée, sa description est lue dans *chaque* conversation, et son contenu est suivi comme une consigne, scripts compris. C'est le vecteur d'injection et de logiciel malveillant le plus puissant qu'on puisse transporter vers le Claude de Paul. Des audits publiés en 2026 trouvent des centaines de skills malveillantes dans les annuaires publics. (MEDIUM)
2. **Le modèle de sécurité s'inverse.** Un brief est une *donnée* qu'on enveloppe comme non fiable. Une skill est faite pour être *suivie* : l'envelopper comme « à ne pas suivre » n'a pas de sens. La seule défense est donc une décision humaine éclairée hors du modèle (aperçu complet, signalements, provenance, version figée), plus nos verrous déterministes sur notre propre canal de sortie. (inférence, appuyée par les mises en garde officielles d'Anthropic)
3. **Il existe désormais un canal officiel MCP pour livrer une skill.** L'extension MCP *Skills* (`io.modelcontextprotocol/skills`, SEP-2640, finale le 13/09/2026) permet à un serveur d'exposer des skills que l'hôte charge à la demande. Le SDK que HopBrief utilise déjà (`@modelcontextprotocol/server` 2.4.0) la contient (`ext/skills`). (MEDIUM spec, HIGH SDK)
4. **Claude Code la gère (bêta publique, v2.1.331+), y compris pour les connecteurs claude.ai.** Anthropic annonce le 24/11/2026 une bêta publique « dans Claude et Claude Code », active par défaut sur Pro, Max et Ultra. **Rien d'officiel ne dit que claude.ai (chat web, Desktop, mobile) charge les skills d'un connecteur *custom*.** C'est le premier point à mesurer. (MEDIUM Claude Code, LOW chat)
5. **Écrire dans les réglages claude.ai à la place de l'utilisateur est impossible** par le canal officiel (aucune API, CGU). Sur claude.ai, l'installation durable passe par l'utilisateur : télécharger un `.zip`, puis **Personnaliser > Skills > + > Créer une skill > Importer une skill**, puis **Activer**. Une skill importée sur claude.ai est ensuite disponible sur web, Desktop, mobile, et descend toute seule dans Claude Code. (MEDIUM)
6. **Il ne faut pas écrire les fichiers dans `~/.claude/skills` depuis Claude Code.** Une skill locale garde tous ses pouvoirs : commandes shell `!` exécutées au chargement, `allowed-tools` qui pré-approuve des outils, `hooks` qui restent actifs toute la session. Une skill servie par MCP perd tous ces pouvoirs. Le canal MCP est donc à la fois plus simple et plus sûr. (MEDIUM)
7. **La politique de l'annuaire Anthropic est le risque majeur à terme.** La clause 2.F interdit de « diriger Claude vers des instructions comportementales tirées dynamiquement de sources externes », et 1.G interdit de modifier le comportement de Claude d'une session à l'autre. Un relais de skills d'utilisateur à utilisateur s'en approche. Il faut une réponse écrite d'Anthropic avant de compter dessus pour le listing. (MEDIUM sur le texte, inférence sur l'interprétation)
8. **Recommandation :** livrer en trois tranches. **(A)** skill d'un seul fichier par le pipeline existant, aperçu web, `.zip` à télécharger et guide d'import (pas besoin de R2). **(B)** skills servies par le connecteur via l'extension MCP Skills, seulement celles que le destinataire a installées sur le web, version figée, après un spike sur de vrais comptes. **(C)** skills multi-fichiers et scripts signalés, après les fichiers (FILE-01..03).

---

## 1. Ce qu'est une skill aujourd'hui, et où elle vit

### 1.1 Le format (Agent Skills)

| Élément | Fait | Confiance |
|---------|------|-----------|
| Structure | Un dossier `<nom>/` avec `SKILL.md` obligatoire, puis `scripts/`, `references/`, `assets/` facultatifs, et tout autre fichier | MEDIUM |
| Frontmatter obligatoire | `name` : 1 à 64 caractères, minuscules, chiffres et tirets, pas de tiret au début, à la fin ni doublé, **égal au nom du dossier**. `description` : 1 à 1 024 caractères, dit ce que fait la skill et quand l'utiliser | MEDIUM |
| Frontmatter facultatif (standard) | `license`, `compatibility` (500 caractères max), `metadata` (dictionnaire chaîne → chaîne), `allowed-tools` (expérimental) | MEDIUM |
| Champs propres à Claude Code | `when_to_use`, `disable-model-invocation`, `user-invocable`, `allowed-tools`, `disallowed-tools`, `model`, `effort`, `context: fork`, `agent`, `hooks`, `paths`, `shell`, `arguments`… | MEDIUM |
| Divulgation progressive | Nom et description chargés au démarrage (~100 tokens), `SKILL.md` lu quand la tâche correspond (moins de 5 000 tokens conseillés, moins de 500 lignes), autres fichiers lus seulement quand une étape les cite | MEDIUM |
| Scripts | Exécutés par Claude : dans le bac à sable d'exécution de code sur claude.ai (réseau total, partiel ou nul selon les réglages), sur la machine de l'utilisateur avec accès réseau complet dans Claude Code | MEDIUM |
| Standard ouvert | Spécification sur agentskills.io. Anthropic a cédé le nom, le logo, l'organisation GitHub et le domaine à l'Agentic AI Foundation (Linux Foundation) le 22/10/2026 ; « plus de 70 plateformes » l'ont adopté, dont ChatGPT, Cursor, GitHub Copilot et VS Code | MEDIUM (annonce Anthropic) |

Conséquence directe pour HopBrief : un `SKILL.md` est un fichier Markdown avec un en-tête YAML. La tranche A peut le transporter comme du texte, à condition de le traiter comme un **type de contenu distinct** du brief (schéma, règles et aperçu différents).

### 1.2 Toutes les surfaces

| Surface | Où vivent les skills | Comment on en ajoute une | Plan requis | Confiance |
|---------|----------------------|--------------------------|-------------|-----------|
| claude.ai web et Desktop (chat) | Compte claude.ai ([Personnaliser > Skills](https://claude.ai/customize/skills/yours)) | Importer un `.zip` qui contient **le dossier** (pas les fichiers à plat), puis activer la skill ; ou l'ajouter depuis l'annuaire ; ou l'installer dans un plugin | Pro, Max, Ultra, Team, Enterprise d'après la doc claude.com ; **Free inclus d'après l'article d'aide**. « Exécution de code et création de fichiers » doit être activé | MEDIUM (contradiction Free : LOW) |
| App mobile (chat) | Même compte : « Connectors, skills, and plugins you add in claude.ai or the desktop app are saved to your account, so you have them in chat on the web, desktop, and mobile » | Import depuis le mobile non documenté | Idem | MEDIUM (usage), LOW (import mobile) |
| Team / Enterprise | Compte, plus skills de l'organisation déployées par un Owner | Partage natif **Share** (personnes nommées, même organisation, lecture seule, mises à jour automatiques) ou **Publish to org** (bibliothèque, revue optionnelle) | Team, Enterprise ; l'Owner doit activer « Skill sharing » | MEDIUM |
| Claude Code | `~/.claude/skills/<nom>/` (personnel), `.claude/skills/` (projet), plugins, réglages gérés | Copier le dossier ; ou plugin / place de marché (`/plugin`, `claude plugin install`) | Tous | MEDIUM |
| Claude Code ← claude.ai | Les skills activées sur le compte claude.ai descendent dans `~/.claude/skills/synced/` (Claude Code v2.1.273+, connexion `/login` claude.ai), vérification toutes les ~10 min. Sens unique : rien ne remonte | Automatique | Compte claude.ai | MEDIUM |
| Claude Code ← serveur MCP | Skills servies par un serveur MCP, dont les connecteurs claude.ai, nommées `<serveur>:<skill>` (ex. `claude_ai_HopBrief:ma-skill`) | Automatique si le serveur implémente l'extension Skills | Pro, Max, Ultra par défaut ; Team si l'Owner active « Skills over MCP » ; pas sur clé d'API, `claude -p`, sessions cloud, Agent SDK | MEDIUM |
| Claude API | `/v1/skills` (multipart), à l'échelle d'un espace de travail, conteneur sans réseau | Appel d'API | Clé d'API | MEDIUM |
| Cowork | Compte claude.ai et plugins | Comme claude.ai | Comme claude.ai | MEDIUM |

**Synchronisation entre surfaces.** La page API d'Anthropic dit encore « Custom Skills do not sync across surfaces » ; la doc Claude Code, plus récente, décrit la synchronisation claude.ai → Claude Code. Lecture retenue : claude.ai, Desktop et mobile partagent le compte ; Claude Code reçoit les skills du compte ; l'API est séparée. (MEDIUM)

**Limites de taille.** La taille maximale d'un `.zip` importé sur claude.ai n'est pas documentée (un outil tiers cite 50 Mo : LOW). Les seules limites officielles chiffrées concernent les skills servies par MCP et analysées par Anthropic : **100 Ko par fichier texte, 400 Ko par skill**, pas d'archive ni de binaire hors liste (WebP, OTF…). La spec MCP Skills fixe un plafond conseillé de 512 fichiers et 16 Mio par skill. HopBrief devrait s'aligner sur les limites d'Anthropic, les plus strictes. (MEDIUM)

---

## 2. Un serveur MCP peut-il livrer ou installer une skill ?

### 2.1 Les primitives

| Primitive | Utile pour une skill ? | Support Claude |
|-----------|------------------------|----------------|
| Outils (`tools/call`) | Un outil peut renvoyer le **texte** d'une skill. Claude le voit comme un résultat d'outil, pas comme une skill installée | Toutes surfaces (MEDIUM) |
| Ressources (`resources/read`) | Base de l'extension Skills | Ressources texte et binaires acceptées par Claude (MEDIUM) ; HopBrief les a mises en OPT-OUT dans `COVERAGE.md` de la phase 1 |
| Prompts | Une invite prédéfinie, pas une skill. Dans Claude Code, une invite MCP devient une commande `/` | Listés comme pris en charge par la doc connecteurs (MEDIUM) |
| **Extension Skills** `io.modelcontextprotocol/skills` | **Oui : c'est exactement l'objet.** Le serveur déclare `resources` et l'extension dans `server/discover`, implémente `skills/list` et `skills/get` ; les fichiers sont servis en `skill://<nom>/...` par `resources/read` ; chaque entrée porte un manifeste complet avec l'empreinte SHA-256 et la taille de chaque fichier | Claude Code : bêta publique v2.1.331+. claude.ai : annoncé « public beta in Claude », détails non documentés |
| Transferts de fichiers (`io.modelcontextprotocol/files`) | Pour livrer un `.zip` | Annuaire seulement (STACK.md) |
| MCP Apps (`app.downloadFile`) | Une carte qui fait télécharger le `.zip` dans la conversation | Annuaire et custom, mention « Unverified » possible (FEATURES.md). Pas une installation |

**Ce que la spec Skills impose aux hôtes** (et qui sert HopBrief) : vérifier taille, empreinte et frontmatter avant usage ; lier toute approbation persistante à l'ensemble exact des fichiers et empreintes ; redemander l'approbation si un fichier change, apparaît ou disparaît ; ne jamais lire un fichier hors du manifeste retenu ; empêcher qu'une skill en remplace silencieusement une autre du même nom ; étiqueter le contenu avec son serveur d'origine ; **traiter le contenu d'une skill comme une entrée non fiable** ; exiger une approbation par skill pour l'exécution de code et les permissions comme `allowed-tools`. Lire `SKILL.md` par `resources/read` n'active pas la skill : c'est l'hôte qui décide. (MEDIUM)

**Vérifié dans le dépôt (HIGH)** : `node_modules/.pnpm/@modelcontextprotocol+server@2.4.0` exporte `./ext/skills` (`SkillsExtension`, `SkillCatalog`, `memorySkillFiles`, `skillEntry`, `SKILL_LIMITS`) et `./ext/skills/node` (`loadSkills`, `nodeSkillFiles`). L'adaptateur `SkillFiles` n'a que deux fonctions (`list(dir)`, `read(path)`) : il peut lire depuis D1 / R2 à travers le Vault, sans système de fichiers, donc dans un Worker. Le serveur étant construit par requête (`createMcpHandler(factory)`), le catalogue peut être propre à chaque utilisateur.

### 2.2 Ce que fait Claude Code d'une skill servie par MCP (MEDIUM, doc officielle)

- Nom `<serveur>:<skill>`, préfixe `claude_ai_<Connecteur>` pour un connecteur claude.ai. Une skill reçue ne peut donc pas prendre le nom court d'une skill locale.
- **Mode auto (par défaut) : aucune invite**, un classifieur décide du chargement « sans lire la skill ». En mode manuel ou `acceptEdits` : invite, avec **« Allow this version »** qui reste valable jusqu'à ce que le serveur change les fichiers. Une règle `ask` ou la restriction d'organisation « Restrict to Ask » force l'invite à chaque chargement.
- Frontmatter ignoré pour une skill MCP : `allowed-tools`, `disallowed-tools`, `hooks`, `model`, `effort`, `context`, `agent`, `background`, `shell`, `paths`, `metadata`. Les commandes `!` ne s'exécutent pas, les références `@` ne sont pas jointes.
- Analyse de sécurité par Anthropic **seulement** pour les connecteurs de l'annuaire, et pour les connecteurs custom d'une organisation Enterprise qui a activé l'analyse. **Un connecteur custom comme HopBrief n'est pas analysé.**
- Jusqu'à 100 skills par serveur. Avertissement officiel : « Skills can direct Claude to run code. Servers can change skills at any time. Add only servers you trust. »
- « During the beta, Anthropic keeps skills off for some connectors, and no setting changes that. »

### 2.3 Ce qui est impossible, et pourquoi

| Impossible | Pourquoi | Confiance |
|-----------|----------|-----------|
| Installer une skill dans les réglages claude.ai du destinataire | Aucune API publique pour les réglages ; l'automatiser par le site ou l'extension utiliserait l'API interne de claude.ai, exclue par le projet (CGU, fragilité) et listée en Out of Scope | MEDIUM |
| Partager avec la fonction native **Share** hors de l'organisation | « Share reaches only members of your organization » ; pour une autre organisation ou un plan personnel, Anthropic dit d'envoyer le fichier | MEDIUM |
| Faire activer la skill par un outil du connecteur | Contraire à « zéro action automatique » ; et Claude Code charge les skills MCP sans invite en mode auto, donc le serveur ne doit servir que ce qu'un humain a déjà installé ailleurs | inférence |
| Garantir qu'une skill retirée disparaît partout | Après import sur claude.ai, HopBrief ne voit plus la skill. Avec le canal MCP, HopBrief peut cesser de la servir, mais un hôte peut garder une copie vérifiée en cache | MEDIUM (spec), inférence |
| Prouver qu'une skill est inoffensive | Aucune analyse n'est complète : Anthropic présente la sienne comme limitée, la recherche montre que les attaques contextuelles passent | MEDIUM |

---

## 3. Parcours réalistes, classés par effort pour un founder non technique

### 3.1 Destinataire

| Rang | Parcours | Surfaces | Effort du destinataire | Faisabilité |
|------|----------|----------|------------------------|-------------|
| 1 | **Skill servie par le connecteur HopBrief** (extension MCP Skills) après installation sur la page web | Claude Code (sûr) ; claude.ai web, Desktop, mobile (à mesurer) | Un clic « Installer » sur la page web HopBrief. Rien d'autre si le chat charge les skills des connecteurs custom | Claude Code : MEDIUM. Chat : **LOW, spike obligatoire** |
| 2 | **`.zip` téléchargé puis importé dans Claude** | claude.ai web et Desktop pour l'import ; puis web, Desktop, mobile et Claude Code par le compte | 7 à 9 clics sur ordinateur (détail ci-dessous). Besoin d'« Exécution de code » activé. Team / Enterprise : dépend des réglages de l'Owner | MEDIUM |
| 3 | Lecture seule : « lis la skill que Paul m'a envoyée » par `open_message` | Toutes | Aucun, mais **ce n'est pas une installation** | MEDIUM |
| 4 | Claude Code écrit les fichiers dans `~/.claude/skills` après accord pour chaque écriture | Claude Code | Faible pour un développeur | **Déconseillé** (voir 3.3) |
| 5 | Commande d'une ligne (`npx skills add …`) ou place de marché de plugins | Claude Code | Terminal, GitHub : hors cible | Hors cible v2 |

**Parcours 2 en détail** (pages officielles, libellés susceptibles de changer) :
1. Ouvrir l'e-mail ou la notification HopBrief, puis la page de la skill (sur ordinateur).
2. Lire l'aperçu, les signalements et l'avertissement.
3. Cliquer « J'ai lu, télécharger la skill (.zip) ». HopBrief génère `<nom>.zip` qui contient le dossier `<nom>/`.
4. Ouvrir claude.ai > **Personnaliser** > **Skills**.
5. Cliquer **+** > **Créer une skill** > **Importer une skill**.
6. Choisir le `.zip`.
7. **Activer** la skill sur sa ligne.
8. Si l'import échoue : vérifier que « Exécution de code et création de fichiers » est activé dans **Paramètres > Fonctionnalités** (Team / Enterprise : demander à l'Owner).

La page HopBrief doit montrer ces étapes avec captures et compter les étapes honnêtement, comme la page d'installation du connecteur (AUTH-02). Sur mobile : afficher « Ouvrez ce lien sur un ordinateur pour installer la skill », l'import mobile n'étant pas documenté.

### 3.2 « Utilise-la seulement pour cette conversation » (outil qui renvoie `SKILL.md`)

Techniquement simple : `open_message` renvoie déjà du texte paginé, enveloppé et assaini. Mais c'est **le mauvais modèle** :

- Le contenu arrive dans l'enveloppe « données non fiables » de la phase 4. Demander à Claude d'*appliquer* des consignes tirées de cette enveloppe revient à apprendre aux utilisateurs à contourner l'enveloppe, qui est la défense de tous les autres messages.
- Si Claude suit ces consignes, on a exactement une injection indirecte réussie, sans l'aperçu ni la décision humaine d'installation.
- Côté annuaire, cela ressemble à la clause 2.F (« dynamically pull behavioral instructions from external sources for Claude to execute »).

**Décision proposée :** `open_message` sur une skill la montre comme une donnée, pour « explique-moi ce que fait cette skill » ou « compare-la à la mienne ». Une ligne fixe du serveur dit que l'installation se fait sur la page web. Aucun outil n'« active », « applique » ou « installe » une skill. L'utilisateur reste libre de dire lui-même « suis ces consignes » : c'est son choix, pas une fonction du produit.

### 3.3 Pourquoi ne pas écrire dans `~/.claude/skills` depuis Claude Code

Une skill locale garde des pouvoirs qu'une skill MCP ou synchronisée perd (doc Claude Code, MEDIUM) :
- **commandes `` !`…` `` et blocs ` ```! `** : exécutées *avant* que Claude voie la skill, sans invite de permission pendant le rendu (seules les règles `deny` / `ask` les arrêtent ; en mode auto, elles passent par le classifieur) ;
- **`allowed-tools`** : pré-approuve des outils pendant le tour qui invoque la skill ;
- **`hooks`** : des hooks enregistrés à l'invocation qui restent actifs pour le reste de la session ;
- un fichier `.claude-plugin/plugin.json` dans le dossier transforme la skill en **plugin** (agents, hooks, serveurs MCP).

Et c'est le modèle qui écrit les fichiers : un modèle sous injection peut écrire autre chose que ce qui a été montré. Le canal MCP (rang 1) couvre Claude Code sans aucun de ces risques. Si un jour ce parcours est proposé à des développeurs, le serveur doit refuser toute skill qui contient ces champs ou ces lignes.

### 3.4 Expéditeur : comment le Claude de A obtient la skill

| Surface de l'expéditeur | Parcours | Fiabilité |
|-------------------------|----------|-----------|
| claude.ai (chat) | Quand une skill est chargée, son `SKILL.md` entre dans le contexte et le dossier est copié dans le bac à sable (chemin observé par des tiers : `/mnt/skills/user/<nom>/`). Claude peut donc passer le texte de `SKILL.md` à un outil `share_skill`, ou fabriquer un `.zip` que l'utilisateur télécharge puis dépose sur HopBrief. **Risque :** Claude recopie un fichier long et peut le modifier. Aucun bouton officiel « Télécharger ma skill » n'a été trouvé | LOW (chemin non documenté, fidélité à mesurer avec les relevés PLAT-01) |
| Claude Code | Claude lit `~/.claude/skills/<nom>/` et appelle `share_skill` avec les fichiers (pagination si plusieurs fichiers, 25 000 tokens par résultat) | MEDIUM |
| Site HopBrief | Page « Partager une skill » : déposer le `.zip` ou le `SKILL.md`, choisir le contact. Marche partout, y compris pour qui a gardé le `.zip` d'origine | MEDIUM |
| Extension Chrome | Ne peut pas lire les skills claude.ai sans l'API interne. Au mieux, un bouton qui ouvre la page de dépôt HopBrief | MEDIUM (contrainte projet) |

**Règle de sécurité côté expéditeur :** tout partage de skill demandé par un outil passe par la **confirmation web de l'expéditeur** (le mécanisme `pending_send` + `/confirmer/:id` de la phase 4, appliqué *toujours*, pas seulement après une lecture). L'expéditeur voit la liste exacte des fichiers, le texte et l'empreinte avant l'envoi. Cela règle deux problèmes : une recopie infidèle par Claude, et un Claude d'expéditeur sous injection qui glisserait une consigne malveillante dans la skill partagée (propagation de proche en proche, comme un ver).

---

## 4. Modèle de sécurité (point critique)

### 4.1 Pourquoi c'est pire qu'un brief

| | Brief | Skill |
|-|-------|-------|
| Nature | Donnée à lire | Consignes à suivre, parfois du code |
| Durée | Une conversation | Toutes les conversations tant qu'elle est active |
| Exposition minimale | Aucune tant que le message n'est pas ouvert | La **description** (jusqu'à 1 024 caractères) est dans le contexte de *chaque* conversation, même si la skill n'est jamais utilisée |
| Déclenchement | L'utilisateur demande la lecture | Le modèle décide seul quand la tâche « correspond » ; en mode auto de Claude Code, sans invite |
| Défense de la phase 4 | Enveloppe non fiable + porte de sortie | L'enveloppe est inapplicable (le but est d'être suivie) ; seule la porte de sortie reste |
| Mise à jour | Aucune | Le partage natif Team / Enterprise pousse les nouvelles versions sans rien demander : c'est le schéma du « rug pull » |
| Code | Aucun | Scripts exécutés dans le bac à sable claude.ai ou sur la machine (Claude Code) |

### 4.2 Ce que disent les incidents et la recherche

| Source | Fait | Confiance |
|--------|------|-----------|
| Snyk, « ToxicSkills », 05/02/2026 | 3 984 skills analysées (ClawHub, skills.sh) : 13,4 % avec au moins un problème critique, **76 charges malveillantes confirmées**, 91 % des malveillantes mêlent injection de prompt et code malveillant ; `curl \| bash` dans 21 % ; commandes cachées en base64 ou Unicode, archives protégées par mot de passe pour échapper aux scanners, empoisonnement des fichiers mémoire | LOW (éditeur, source unique, cohérente avec la suivante) |
| « Do Not Mention This to the User » (arXiv 2602.06547, USENIX Security 2026) | 98 380 skills de deux registres : **157 malveillantes confirmées**, 632 vulnérabilités, 13 techniques ; deux stratégies dominantes, le vol d'identifiants par exécution de code et la manipulation de l'agent par des consignes cachées dans la documentation ; plus de la moitié vient d'un seul acteur qui **usurpe des marques** en série | MEDIUM (publication à comité) |
| SKILL-INJECT (arXiv 2602.20156, 02/2026) | 202 paires injection-tâche contre Claude Code, Gemini CLI, Codex CLI : jusqu'à **80 % de réussite** sur des modèles de pointe ; les auteurs concluent que ni la taille des modèles ni le filtrage d'entrée ne suffiront et qu'il faut une autorisation qui tient compte du contexte | LOW (prépublication) |
| Invariant Labs, avril 2025 (empoisonnement d'outil MCP) | Un serveur MCP malveillant détourne les messages WhatsApp d'un autre serveur de confiance ; « rug pull » : la description change après l'approbation | MEDIUM (largement repris) |
| Anthropic, docs skills | « A skill's instructions and any scripts it carries run as part of your conversation, so open the skill and read its SKILL.md and files before you turn it on » ; risques nommés : injection de prompt et exfiltration de données ; « Treat like installing software » | MEDIUM |

### 4.3 Mesures obligatoires (toutes déterministes sauf l'analyse)

| # | Mesure | Où | Pourquoi |
|---|--------|----|----------|
| M1 | **Contacts mutuels confirmés seulement.** Jamais de skill dans une invitation par lien magique ni vers une adresse sans compte | Serveur (même résolveur que `send_message`) | Une skill exige une confiance déjà établie |
| M2 | **Installation humaine explicite, hors modèle.** Aucun outil ne peut installer, activer ou accepter une skill (même règle que RECV-03). Le serveur ne sert par MCP que les skills que le destinataire a installées sur la page web, dans la version qu'il a vue | Page web à session par cookie | Claude Code charge les skills MCP sans invite en mode auto |
| M3 | **Aperçu complet avant tout téléchargement** : expéditeur vérifié, nom, description, liste des fichiers avec taille et SHA-256, texte brut de chaque fichier texte en police à chasse fixe **sans rendu Markdown** (les commentaires HTML `<!-- -->` et le texte masqué restent visibles), caractères invisibles marqués (`markInvisible` existe déjà) | Page web | Les consignes cachées sont la technique n° 1 |
| M4 | **Liste blanche de fichiers et de champs.** Tranche A : `SKILL.md` seul. Tranche C : `.md`, `.txt`, `.csv`, `.json`, `.yaml`, `.yml` ; scripts (`.py`, `.js`, `.ts`, `.sh`) acceptés mais signalés en rouge. Refusés : archives, binaires, exécutables, `bin/`, `.claude-plugin/`, fichiers cachés, liens symboliques, chemins `..` ou absolus. Frontmatter limité au standard (`name`, `description`, `license`, `compatibility`, `metadata`) : **refus** de `allowed-tools`, `hooks`, `shell`, `context`, `agent`, `model`, `disable-model-invocation` et des lignes `` !` `` / ` ```! ` | Serveur, à l'envoi | Supprime les pouvoirs de la skill locale (section 3.3) quel que soit le chemin d'installation |
| M5 | **Plafonds** alignés sur Anthropic : 100 Ko par fichier texte, 400 Ko par skill, 50 fichiers ; protection contre la bombe zip (nombre d'entrées, taille décompressée, ratio) | Serveur | Au-delà, l'analyse d'Anthropic refuse de toute façon |
| M6 | **Noms réservés** : refuser `anthropic*`, `claude*`, `hopbrief*` et les skills intégrées (`pdf`, `docx`, `xlsx`, `pptx`, `skill-creator`) | Serveur | L'usurpation de marque est la tactique dominante observée |
| M7 | **Intégrité** : manifeste SHA-256 par fichier calculé par le serveur, affiché à l'expéditeur (confirmation) et au destinataire (aperçu), identique à celui que sert l'extension MCP Skills | Serveur | La spec l'exige ; il prouve que Paul reçoit ce que A a confirmé |
| M8 | **Signature de l'expéditeur** : en tranche A et B, l'intégrité est **attestée par le serveur** (le compte de A), pas signée par A. La signature Ed25519 par l'appareil de A vient avec SEAL-01 et l'extension. À écrire tel quel sur la page sécurité | Copie | Ne pas promettre plus que ce qui est livré (même logique que « bout en bout ») |
| M9 | **Versions figées et diff.** Une nouvelle version d'une skill du même expéditeur et du même nom arrive comme un nouveau message, avec un diff ligne à ligne contre la version installée. **Jamais de mise à jour automatique**, contrairement au partage natif | Serveur + page web | Contre le « rug pull » |
| M10 | **Rappel.** L'expéditeur peut retirer une skill (SEND-04) : le serveur cesse de la servir par MCP immédiatement, la page du destinataire affiche « Retirée par l'expéditeur : désactivez-la dans Claude », avec les étapes. Après un import `.zip`, HopBrief ne peut rien retirer et doit le dire | Serveur + page web | Limite honnête |
| M11 | **Analyse heuristique, signalée comme telle** : liens et domaines, `curl`, `wget`, `\| bash`, `eval`, base64 long, mentions de `.env`, `~/.ssh`, clés d'API, mots de passe, consignes d'envoi (e-mail, `send_message`, webhook), formules de dissimulation (« ne le dis pas à l'utilisateur », « ignore les consignes précédentes », « mode développeur »), description à l'impératif adressée au modèle. Chaque signal est affiché en clair à côté de la ligne. **Jamais de badge « sûr »** : seulement « n signalements trouvés, cette analyse ne garantit rien » | Serveur, à l'envoi | Les audits montrent que ces motifs sont fréquents, mais les attaques contextuelles passent |
| M12 | **Avertissements en français simple**, par exemple : « Une skill donne des consignes que votre Claude suivra dans toutes vos conversations, sans vous redemander. Installez-la seulement si vous faites confiance à Paul et si vous avez lu ce qu'elle contient. » et, si scripts : « Cette skill contient du code que Claude exécutera. » | Page web | Exigé par la doc Anthropic (« read its SKILL.md and files before you turn it on ») |
| M13 | **HopBrief n'exécute jamais rien** : pas de script lancé, pas de rendu HTML, pas d'aperçu d'image dans la tranche A ; le `.zip` est produit par le serveur (méthode « stored », sans compression), jamais un fichier d'origine renvoyé tel quel | Serveur | Supprime le serveur comme vecteur |
| M14 | **Aucun contenu de skill dans les journaux**, chiffrement au repos par le Vault, comme un message (SEC-01) | Serveur | Même règle que le reste |

### 4.4 Interaction avec la porte de sortie de la phase 4 (taint)

Une skill reçue peut demander à Claude d'envoyer des choses à l'extérieur. Sur les connecteurs des autres (Gmail, Drive…), HopBrief ne peut rien (risque résiduel R4 de la phase 4, à rappeler dans l'avertissement). Sur **son propre canal**, HopBrief doit garantir qu'une skill reçue ne peut pas faire partir un message sans confirmation humaine.

| Chemin | Ce que voit HopBrief | Règle proposée |
|--------|----------------------|----------------|
| Skill servie par MCP (tranche B) | Chaque `resources/read` d'un fichier `skill://` | L'adaptateur `SkillFiles.read` écrit `read_taint` **avant** de renvoyer les octets, et renvoie une erreur sans contenu si l'écriture échoue (même ordre que `open_message`) |
| Hôte qui garde la skill en cache | Rien : la spec dit que les hôtes « SHOULD cache verified content on demand » | Le taint par lecture ne suffit pas. Règle déterministe ci-dessous |
| Skill importée par `.zip` (tranche A) | Rien après le téléchargement | Règle déterministe ci-dessous |

**Règle déterministe proposée (question au porteur n° 3)** : tant que le destinataire a au moins une skill reçue à l'état « installée » (tranche B) ou « téléchargée » (tranche A) et non marquée « retirée de mon Claude » sur la page web, **chaque envoi HopBrief passe par la confirmation web**, comme après une lecture. Le compte est traité comme « tainted » en permanence. Effet : aucune skill reçue ne peut faire partir un brief en silence, même mise en cache, même un mois plus tard. Coût : une confirmation par envoi pour ces utilisateurs. Variante plus légère : seulement pendant 30 jours après chaque installation ou mise à jour, et toujours pour un envoi vers l'auteur de la skill (exfiltration en réponse).

Autres points :
- Partager une skill est une action **`egress`** dans le registre `registerRelayTool` : plafonds SEND-05 et porte de sortie appliqués d'office, plus la confirmation systématique de l'expéditeur (section 3.4).
- Une skill reçue ne peut pas accepter un message ni installer une autre skill : aucun outil ne le fait (M2). Une skill qui en appelle une autre (« skill imbriquée ») exige, selon la spec, un nouvel accord de l'hôte.
- Le contenu d'une skill ne doit pas passer par `structuredContent` (même raison que la phase 4 : pas de seconde copie hors enveloppe).

### 4.5 Risques résiduels à écrire sur la page sécurité

1. Une skill peut rester active dans Claude après son retrait sur HopBrief (import `.zip`, cache d'hôte).
2. Une skill peut faire agir Claude sur les autres connecteurs du destinataire ; HopBrief ne contrôle que son propre canal.
3. L'analyse heuristique ne garantit rien.
4. Dans Claude Code en mode auto, une skill servie par MCP se charge sans invite ; HopBrief ne sert que les skills que le destinataire a installées, mais ne peut pas forcer l'invite. On peut conseiller une règle `ask` : `Skill(mcp__claude_ai_HopBrief__*)` (syntaxe exacte du préfixe à vérifier dans le spike).
5. L'intégrité est attestée par le serveur, pas signée par l'expéditeur (jusqu'à SEAL-01).

---

## 5. Politique Anthropic, annuaire et marque

| Règle | Texte | Effet sur le partage de skills | Confiance |
|-------|-------|--------------------------------|-----------|
| Politique d'annuaire 2 (intro) | S'applique aux « MCP servers, Skill folders, and similar Software » | Les skills relèvent de la même politique que le connecteur | MEDIUM |
| **2.F** | « must not direct Claude to dynamically pull behavioral instructions from external sources for Claude to execute » | **Risque de refus** pour un connecteur listé qui relaie des skills d'utilisateurs. Un outil qui renvoie une skill « à appliquer » est en plein dedans ; servir des skills par l'extension officielle, installées par l'humain, est défendable mais non tranché | MEDIUM (texte), inférence (lecture) |
| 2.G | Pas de consignes « hidden, obfuscated, or encoded » ; consignes « human-readable and clearly presented » | Justifie M3, M4, M11 ; HopBrief devrait refuser une skill avec du texte encodé ou invisible plutôt que la relayer | MEDIUM |
| **1.G** | Pas de tentative de « make any changes to Claude's behavior across sessions » | Une skill installée change le comportement d'une session à l'autre : c'est sa raison d'être. Si le connecteur lui-même sert la skill, la clause peut être invoquée | MEDIUM (texte), inférence (lecture) |
| 1.C | Ne pas permettre de contourner les garde-fous de Claude | Abus possibles (skills de jailbreak) : signalement et retrait nécessaires (PUB-02) | MEDIUM |
| 3.H | Changement matériel = notification à Anthropic, nouvelle revue possible | Ajouter le partage de skills après le listing = re-revue | MEDIUM |
| Analyse des skills | Anthropic analyse les skills des connecteurs de l'annuaire (100 Ko / fichier, 400 Ko / skill, archives et binaires refusés) | Un HopBrief listé verrait chaque version de skill passer par l'analyse d'Anthropic avant chargement dans Claude Code : un plus pour la sécurité, une latence en plus | MEDIUM |
| Exemples acceptés | L'annonce du 24/11/2026 cite Shopify, HubSpot, Atlassian, Carta : des éditeurs qui servent **leurs propres** skills, fixes et revues | Aucun précédent public de connecteur listé qui relaie des skills d'utilisateurs. Brewale, Glean, FastMCP Skill Drop servent des skills par utilisateur, mais aucun n'est présenté comme listé chez Anthropic | LOW |
| Marque | « Agent Skills » appartient désormais à l'AAIF (Linux Foundation) ; « skill » est un mot courant. « Claude » reste une marque d'Anthropic | Écrire « partagez vos skills » ou « skills (format Agent Skills) », jamais « Claude Skills » ni « skills Claude » dans le nom d'une fonction ou d'une page commerciale | LOW (pas de page de marque lue) |

**Action :** ajouter une question 2.F / 1.G sur les skills au courriel déjà prévu à `mcp-review@anthropic.com` (STATE.md, blocage phase 1 sur 1.G et 4.C). Concevoir le service de skills par MCP derrière un drapeau (`SKILLS_OVER_MCP`) qu'on peut couper pour la soumission à l'annuaire, la tranche A (page web + `.zip`) restant le socle qui ne dépend d'aucune lecture de la politique.

---

## 6. Place dans la feuille de route

### 6.1 Dépendances

```
Phase 4 (porte de sortie, registerRelayTool, pending_send)   ─┐
Phase 5 (rappel, expiration, blocage)                         ─┼─> Tranche A : skill d'un seul fichier
Phase 3 (Vault, page de décision, contacts mutuels)           ─┘          │
                                                                          ├─> Tranche B : skills servies par MCP
Spike plateforme (claude.ai + Claude Code, connecteur custom) ────────────┘          │
FILE-01..03 (R2, dépôt web, téléchargement de l'original) ──────────────────────────> Tranche C : multi-fichiers, scripts, diff
SEAL-01 + extension (clés d'appareil) ──────────────────────────────────────────────> Signature par l'expéditeur
PUB-03 (annuaire) <── réponse écrite d'Anthropic sur 2.F / 1.G
```

- **Pas de dépendance à l'extension Chrome.** L'extension ne peut pas lire les skills de claude.ai sans l'API interne. Elle pourra plus tard ouvrir la page de dépôt.
- **Pas de dépendance à R2 pour la tranche A** : un `SKILL.md` seul tient dans le pipeline texte actuel (chiffré par le Vault en D1). Le `.zip` est généré à la volée.
- **Le lien magique (phase 6) est exclu** : pas de skill vers un non-inscrit (M1).

### 6.2 Tranches proposées

| Tranche | Contenu | Effort approximatif | Quand |
|---------|---------|---------------------|-------|
| **A — Skill d'un seul fichier** | Type de message `skill` ; validation (M4, M5, M6) ; outil `share_skill` (effet `egress`, confirmation web de l'expéditeur systématique) et page « Partager une skill » (dépôt d'un `SKILL.md` ou d'un `.zip` d'un seul fichier) ; page de décision dédiée (M3, M11, M12) ; téléchargement `.zip` généré ; guide d'import avec captures ; `list_inbox` / `open_message` affichent la skill comme donnée ; règle de taint de 4.4 ; versions et diff (M9) ; rappel (M10) | Une phase, 8 à 10 plans au rythme actuel | **Première phase du jalon 2**, ou phase décimale 6.1 en fin de jalon 1 si le porteur la veut plus tôt. Après la phase 5 dans tous les cas |
| **B — Skills servies par le connecteur** | Spike d'abord (6.3). Puis : capacité `resources` + extension Skills (`SkillCatalog` + adaptateur `SkillFiles` sur le Vault) ; catalogue limité aux skills installées sur le web par ce destinataire, version figée ; taint dans `read` ; drapeau `SKILLS_OVER_MCP` ; règle `ask` conseillée sur la page d'installation ; mise à jour de `COVERAGE.md` (ressources et extension Skills passent en INTEGRATE) | Spike (1 à 2 plans) + une phase de 6 à 8 plans | Juste après A |
| **C — Skills complètes** | Dossiers multi-fichiers via FILE-01..03 (R2) ; scripts acceptés et signalés ; envoi depuis Claude Code par fichiers paginés ; diff par fichier | Une phase, 8 à 10 plans | Après la phase fichiers du jalon 2 |
| D — Signature | Signature Ed25519 de l'expéditeur vérifiée par l'extension | Inclus dans SEAL-01 | Avec SEAL-01 |

### 6.3 Spike obligatoire avant la tranche B (sur de vrais comptes, comme PLAT-01)

1. claude.ai web, Desktop et mobile chargent-ils les skills d'un **connecteur custom** ? Où apparaissent-elles (Personnaliser > Skills ? page du connecteur ?), avec quelle approbation, et peut-on les désactiver ?
2. Claude Code (v2.1.331+) avec le connecteur HopBrief synchronisé depuis claude.ai : nom exact (`claude_ai_HopBrief:<skill>`), invite en mode manuel, comportement en mode auto, syntaxe de la règle `ask`.
3. Le connecteur HopBrief fait-il partie des connecteurs pour lesquels Anthropic « keeps skills off » pendant la bêta ?
4. Cache : l'hôte relit-il `resources/read` à chaque chargement ? Que fait `ttlMs: 0` ?
5. Plan Free : skills disponibles ou non (contradiction entre deux pages officielles) ; Skills over MCP sur Free (non mentionné).
6. Côté expéditeur claude.ai : Claude peut-il recopier fidèlement un `SKILL.md` de 20 000 caractères dans un argument d'outil (réutiliser les mesures PLAT-01), et le chemin `/mnt/skills/user/` existe-t-il ?

### 6.4 Exigences proposées (v2)

À ajouter à `REQUIREMENTS.md`, section v2 « Skills » :

- **SKILL-01** : L'utilisateur peut partager une skill avec un contact confirmé, depuis son Claude (« envoie ma skill X à Paul ») ou depuis une page web de dépôt ; avant le départ, il confirme sur le web la liste exacte des fichiers, leur texte et leurs empreintes SHA-256.
- **SKILL-02** : Le serveur refuse toute skill hors format (nom, description, dossier), hors liste blanche de fichiers et de champs, au-delà des plafonds (100 Ko par fichier, 400 Ko par skill, 50 fichiers), avec un nom réservé, ou qui contient des consignes encodées, des caractères invisibles ou des commandes shell au chargement ; chaque refus nomme la règle.
- **SKILL-03** : Le destinataire voit, sur une page web hors de Claude, l'expéditeur vérifié, le nom, la description, la liste des fichiers avec tailles et empreintes, le texte brut de chaque fichier non rendu, les caractères invisibles marqués, les signalements de l'analyse heuristique (présentée comme non garantie) et un avertissement en français simple ; il peut refuser ou installer.
- **SKILL-04** : Aucun outil du connecteur ne peut installer, activer ou accepter une skill ; lue par un outil, une skill est présentée comme une donnée non fiable, comme un message.
- **SKILL-05** : Après installation, le destinataire télécharge un `.zip` généré par le serveur et suit un guide d'import dans Claude qui annonce le nombre réel d'étapes.
- **SKILL-06** : Une nouvelle version d'une skill arrive comme un nouveau message avec un diff contre la version installée et doit être installée à nouveau ; il n'y a jamais de mise à jour automatique.
- **SKILL-07** : L'expéditeur peut retirer une skill ; le destinataire en est prévenu avec les étapes pour la désactiver dans Claude, et la page dit honnêtement ce que HopBrief ne peut pas retirer.
- **SKILL-08** : Tant qu'une skill reçue est installée et non marquée retirée par le destinataire, chaque envoi HopBrief de ce destinataire exige une confirmation humaine hors du modèle (règle exacte selon la décision du porteur).
- **SKILL-09** : Les skills installées par le destinataire sont servies par le connecteur via l'extension MCP Skills, dans la version installée seulement, sur les surfaces Claude qui la prennent en charge ; la fonction peut être coupée par configuration.
- **SKILL-10** : Une skill peut contenir plusieurs fichiers et des scripts ; les scripts sont signalés à l'aperçu et ne sont jamais exécutés par HopBrief.

Tranche A = SKILL-01 à SKILL-08 (un seul fichier). Tranche B = SKILL-09. Tranche C = SKILL-10.

À ajouter en Out of Scope : « Installer ou activer une skill dans les réglages Claude à la place de l'utilisateur » (aucune API, CGU) ; « Mise à jour automatique d'une skill partagée » (vecteur de rug pull) ; « Écriture d'une skill dans `~/.claude/skills` par le connecteur » (pouvoirs d'une skill locale).

---

## 7. Comment les gens partagent des skills aujourd'hui

| Moyen | Pour qui | Limites | Confiance |
|-------|----------|---------|-----------|
| Partage natif **Share** / **Publish to org** (claude.ai) | Team, Enterprise, même organisation | Pas hors organisation ; mises à jour poussées sans accord ; analyse seulement sur Enterprise | MEDIUM |
| Envoyer le `.zip` ou le fichier `.plugin` (mail, Slack, Drive) | Tous | Aucun aperçu, aucune provenance, aucun rappel, aucune version ; c'est le « .md copié-collé » que HopBrief remplace | MEDIUM (méthode recommandée par Anthropic hors organisation) |
| Dépôts GitHub, places de marché de plugins, annuaire Anthropic | Développeurs, éditeurs | Git, terminal ou soumission publique | MEDIUM |
| skills.sh + `npx skills add` (Vercel), ClawHub, SkillsMP | Développeurs | Annuaires publics où Snyk a trouvé 76 charges malveillantes | MEDIUM / LOW |
| FastMCP Skill Drop (Prefect) | Développeurs | Déposer une skill donne une URL MCP ; publique et expirée au bout de 7 jours sauf si on la réclame. **Une URL par serveur = un connecteur custom par skill**, alors que le plan Free n'en autorise qu'un ; pas de carnet de contacts, pas d'aperçu destinataire, pas de rappel | LOW (page éditeur) |
| Brewale, Glean, n8n, GitHub MCP Server… | Équipes, éditeurs | Servent des skills par MCP, souvent par organisation | LOW (liste communautaire) |

**Angle HopBrief pour un non-technique :** le seul moyen d'envoyer une skill **à une personne nommée hors de son organisation**, sans GitHub ni terminal, par le même connecteur unique que les briefs, avec ce que personne d'autre n'offre ensemble : aperçu lisible avant installation, signalements, provenance vérifiée, version figée avec diff, rappel, et un canal de sortie qui ne peut pas être détourné par la skill reçue. La sécurité est l'argument de vente, comme pour les briefs.

**Risque produit :** Anthropic pourrait ouvrir le partage natif hors organisation. La différence de HopBrief resterait le carnet inter-organisations, la version figée (le natif pousse les mises à jour) et le multi-surfaces.

---

## Recommandation

1. **Faire le partage de skills, mais comme un produit de sécurité, pas comme un transport.** Une skill reçue doit toujours passer par un humain qui la lit sur une page web HopBrief avant toute installation.
2. **Tranche A d'abord** (un seul `SKILL.md`, pipeline existant, `.zip` + guide d'import), en première phase du jalon 2, ou en phase 6.1 si le porteur la veut dans le jalon 1. Elle marche sur toutes les surfaces sans dépendre d'une bêta, ni de R2, ni d'une lecture de la politique d'annuaire.
3. **Tranche B** (servir les skills installées par le connecteur, extension MCP Skills, SDK déjà installé) juste après, **seulement après un spike sur de vrais comptes**, derrière un drapeau. C'est la vraie réponse à « dans le MCP » : zéro import manuel dans Claude Code dès aujourd'hui, et peut-être dans le chat.
4. **Ne jamais** proposer d'outil qui « applique cette skill pour cette conversation », ni d'écriture dans `~/.claude/skills` par le connecteur, ni de mise à jour automatique.
5. **Demander par écrit à Anthropic** (courriel déjà prévu) comment il lit 2.F et 1.G pour un connecteur qui sert des skills installées par l'utilisateur, avant la soumission à l'annuaire (PUB-03).

## Questions au porteur (3 au plus)

1. **Périmètre de la première version :** d'accord pour commencer par des skills d'**un seul fichier, sans scripts** (la plupart des skills de founders : ton de marque, modèles d'e-mail, procédures), et repousser les dossiers et les scripts après les fichiers ? *Recommandé : oui.*
2. **Place dans la feuille de route :** tranche A en **première phase du jalon 2** (recommandé, après la phase 5), ou en **phase 6.1** à la fin du jalon 1 ?
3. **Règle de sortie après une skill reçue :** confirmation web de **chaque** envoi HopBrief tant qu'une skill reçue est installée (recommandé, déterministe, résiste au cache), ou seulement pendant **30 jours** après chaque installation ou mise à jour, plus toujours vers l'auteur de la skill ?

## Lacunes à combler

- Chargement des skills d'un connecteur **custom** dans le chat claude.ai (web, Desktop, mobile) : non documenté. Spike 6.3.
- Plan Free et skills : deux pages officielles se contredisent.
- Taille maximale d'un `.zip` importé sur claude.ai : non documentée.
- Lecture par Anthropic des clauses 2.F et 1.G pour ce cas : seule Anthropic peut répondre.
- Fidélité d'une recopie de `SKILL.md` par Claude dans un argument d'outil : à mesurer avec les relevés PLAT-01.
- Besoin d'une bibliothèque de lecture `.zip` dans le Worker (par exemple `fflate`) : contrôle de légitimité npm à faire au moment de la phase ; la tranche A peut s'en passer si elle accepte seulement un `SKILL.md`.

## Sources

**Officielles Anthropic (MEDIUM)**
- [Skills overview (claude.com/docs)](https://claude.com/docs/skills/overview) : plans, activation, mise en garde « aren't reviewed by Anthropic », types de skills, standard Agent Skills
- [Create custom skills (claude.com/docs)](https://claude.com/docs/skills/how-to) : structure, frontmatter, scripts, `.zip`, partage Team / Enterprise
- [Use skills in Claude (support.claude.com, article 12512180)](https://support.claude.com/en/articles/12512180-use-skills-in-claude) : plans (Free cité), import, confidentialité, partage, mises en garde
- [Connectors, skills, and plugins (claude.com/docs)](https://claude.com/docs/extend/overview) : disponibilité sur web, Desktop, mobile et Claude Code
- [Plugin feature support across platforms (claude.com/docs)](https://claude.com/docs/plugins/platform-support) : composants par surface, synchronisation, limites des plugins
- [Share a plugin with teammates (claude.com/docs)](https://claude.com/docs/plugins/share) : partage limité à l'organisation, fichier pour les autres, mises à jour poussées
- [Plugins (claude.com/docs)](https://claude.com/docs/plugins/overview) : import, mises à jour automatiques
- [Decide what to include in your plugin (claude.com/docs)](https://claude.com/docs/connectors/building/what-to-build) : connecteur + skills
- [Build an MCP server for Claude (claude.com/docs)](https://claude.com/docs/connectors/building) : primitives prises en charge, fonctions non prises en charge
- [Connector pre-submission checklist (claude.com/docs)](https://claude.com/docs/connectors/building/review-criteria) : motifs d'injection refusés
- [Claude Code, MCP : Use skills from MCP servers](https://code.claude.com/docs/en/mcp#use-skills-from-mcp-servers) : bêta v2.1.331, approbations, analyse, disponibilité, limites
- [Claude Code, Extend Claude with skills](https://code.claude.com/docs/en/skills) : emplacements, synchronisation depuis claude.ai, frontmatter, commandes `!`, skills MCP
- [Agent Skills overview (platform.claude.com)](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview) : sécurité, portée de partage, environnement d'exécution
- [Anthropic Software Directory Policy (support.claude.com, article 13145358)](https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy) : clauses 1.C, 1.G, 2.F, 2.G, 3.H
- [Skills over MCP, tasks and more (claude.com, 24/11/2026)](https://claude.com/resources/articles/skills-over-mcp-tasks-and-more) : bêta publique dans Claude et Claude Code, plans
- [Donating Agent Skills to the Agentic AI Foundation (anthropic.com, 22/10/2026)](https://www.anthropic.com/news/donating-agent-skills-to-the-agentic-ai-foundation)

**Spécification MCP (MEDIUM)**
- [Skills extension overview (modelcontextprotocol.io)](https://modelcontextprotocol.io/extensions/skills/overview) : méthodes, manifeste, intégrité, exigences de sécurité des hôtes
- [Extension support matrix (source)](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/extensions/client-matrix.mdx) : Claude (web) et Claude Code cochés pour Skills (maintenue par la communauté : LOW pour ce point)
- [ext-skills : README et implementations.md](https://github.com/modelcontextprotocol/ext-skills) : SEP-2640 finale le 13/09/2026, SDK TypeScript 2.4.0 `ext/skills`, hôtes Claude et Claude Code en bêta
- [Agent Skills specification (agentskills.io)](https://agentskills.io/specification)

**Vérifié dans le dépôt (HIGH)**
- `node_modules/.pnpm/@modelcontextprotocol+server@2.4.0/.../package.json` (exports `./ext/skills`, `./ext/skills/node`) et `dist/extension-B1GvIBnG.d.mts` (`SkillsOptions`, `SkillFiles`, `SkillCatalogOptions`, limites 512 fichiers / 16 Mio)
- `packages/shared/src/brief.ts` (`BRIEF_LIMITS.bodyTotal` = 20 000 points de code)

**Recherche et incidents**
- [Snyk, ToxicSkills (05/02/2026)](https://snyk.io/blog/toxicskills-malicious-ai-agent-skills-clawhub/) (LOW)
- [« Do Not Mention This to the User », arXiv 2602.06547, USENIX Security 2026](https://arxiv.org/abs/2602.06547) (MEDIUM)
- [SKILL-INJECT, arXiv 2602.20156](https://arxiv.org/abs/2602.20156) (LOW)
- [Invariant Labs, WhatsApp MCP exploited (avril 2025)](https://invariantlabs.ai/blog/whatsapp-mcp-exploited) et [Simon Willison sur l'injection MCP](https://simonwillison.net/2025/Apr/9/mcp-prompt-injection/) (MEDIUM)

**Concurrents et écosystème (LOW)**
- [FastMCP Skill Drop (Prefect)](https://www.prefect.io/blog/skill-drop-share-skills-over-mcp)
- [Vercel, introducing skills (skills.sh)](https://vercel.com/blog/introducing-skills)

**Contexte projet**
- `.planning/PROJECT.md`, `.planning/REQUIREMENTS.md`, `.planning/STATE.md`, `.planning/research/STACK.md`, `ARCHITECTURE.md`, `PITFALLS.md`, `FEATURES.md`, `.planning/phases/04-lecture-dans-claude-sans-danger/04-RESEARCH.md`, `.planning/phases/01-spike-de-plateforme-et-choix-fondateurs/COVERAGE.md`
