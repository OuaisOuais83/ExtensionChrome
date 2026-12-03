# Roadmap: HopBrief

## Milestones

- ✅ **v1.0 Jalon 1** — Phases 1-7 (dont 04.1) (shipped 2026-12-02)
- 🚧 **v2.0 Jalon 2** — Phases 8-18 (in progress)

## Phases

<details>
<summary>✅ v1.0 Jalon 1 (Phases 1-7) — SHIPPED 2026-12-02</summary>

- [x] Phase 1: Spike de plateforme et choix fondateurs (7/7 plans) — completed 2026-12-02 (PLAT-01 reporté, porteur)
- [x] Phase 2: Compte et connecteur (8/8 plans) — completed 2026-12-02
- [x] Phase 3: Envoi de brief entre contacts (10/10 plans) — completed 2026-12-02
- [x] Phase 4: Lecture dans Claude sans danger (12/12 plans) — completed 2026-12-02
- [x] Phase 04.1: Notifications sans e-mail (INSERTED) (7/7 plans) — completed 2026-12-02
- [x] Phase 5: Suivi, rappel et blocage (9/9 plans) — completed 2026-12-02
- [x] Phase 6: Invitation par lien magique (12/12 plans) — completed 2026-12-02
- [x] Phase 7: Identité visuelle et page d'accueil (10/10 plans) — completed 2026-12-02

Détail complet : `milestones/v1.0-ROADMAP.md` ; exigences : `milestones/v1.0-REQUIREMENTS.md` ; phases : `milestones/v1.0-phases/`.

</details>

### 🚧 v2.0 Jalon 2 (In Progress)

**Milestone Goal:** Faire de HopBrief un échange à double sens utilisable au quotidien par des personnes et des équipes (réponse en retour, skills, briefs plus confortables, autres IA, espace équipe, fichiers, extension Chrome), puis le monétiser et le lancer publiquement, sans jamais affaiblir les invariants de sécurité du jalon 1.

**Ordre :** périmètre et priorités validés par le porteur le 2026-12-01 (réponse en retour d'abord, puis skills, autres IA, espace équipe, confort des briefs), ordre des phases 8 à 18 fixé par l'orchestrateur le 2026-12-02 et retenu tel quel. Seule différence avec la note du 2026-12-01 : le confort des briefs passe avant les autres IA et l'espace équipe, parce que les listes d'envoi (BRIEF-02) et le modèle de versions servent l'espace équipe (listes internes de TEAM-03) et que ces améliorations ne demandent aucun compte externe. Aucune fusion ni scission par rapport à la liste validée : chaque phase livre une capacité cohérente et vérifiable seule ; l'espace équipe est en deux phases (12 et 15) comme demandé, parce que l'entrée par domaine, le SSO, les règles et les notifications Slack / Teams dépendent de comptes externes que les phases 8 à 12 n'exigent pas.

**Invariants de sécurité hérités du jalon 1 (contraintes explicites de chaque phase, rappelées ci-dessous pour les phases 8 à 12) :**
- **I1 Contacts validés** : tout envoi (brief, réponse, version, skill, liste) ne vise que des contacts confirmés des deux côtés (ou une invitation sous les règles de la phase 6).
- **I2 Porte d'acceptation hors modèle** : avant une décision humaine sur le web, Claude ne voit que des métadonnées produites par le serveur ; aucun outil n'accepte, n'installe ni n'active.
- **I3 Enveloppe non fiable** : tout contenu tiers lu par Claude passe par l'enveloppe à délimiteur aléatoire et l'assainisseur ; jamais par `structuredContent`.
- **I4 Taint et garde de sortie** : après une lecture (ou tant qu'une skill reçue est installée), tout envoi sortant est retenu et confirmé par un humain sur `/confirmer/:id` ; plafonds d'envoi atomiques.
- **I5 Aucun contenu dans les journaux** : ni texte, ni nom de fichier, ni jeton, ni URL signée ; canari prouvé à chaque phase.
- **I6 Aucune action automatique à la réception** : rien ne s'exécute, ne s'ingère ni ne répond seul.

- [ ] **Phase 8: Réponse en retour et boutons Copier** - Répondre à un brief depuis son Claude dans le même fil, avec toutes les protections ; boutons Copier par un script minimal de même origine
- [ ] **Phase 9: Partage de skills, tranche A** - Skill d'un seul fichier envoyée à un contact, aperçu web, `.zip` et guide d'import, confirmation de chaque envoi tant qu'une skill reçue est installée
- [ ] **Phase 10: Confort des briefs** - Versions avec différences, listes d'envoi, suivi des actions avec accord, lecture unique, modèles
- [ ] **Phase 11: Autres IA** - Recherche des surfaces MCP de ChatGPT, Le Chat, Copilot et Gemini, puis réception et envoi entre Claude et une autre IA
- [ ] **Phase 12: Espace équipe** - Espace d'entreprise, membres contacts entre eux, admin sans accès au contenu, suspension immédiate, guide d'installation pour l'organisation
- [ ] **Phase 13: Fichiers** - Lien de dépôt web (mobile compris), chiffrement avant R2, manifeste et lecture paginée par Claude
- [ ] **Phase 14: Extension Chrome** - Panneau latéral, badge, « Ouvrir dans Claude », « Envoyer à… » et glisser-déposer, capture de conversation sur clic
- [ ] **Phase 15: Équipe avancée et notifications entreprise** - Entrée par domaine, règles, journal, SSO, DPA ; Slack, Teams, webhook perso, PWA iPhone
- [ ] **Phase 16: Monétisation** - Dotation mensuelle, limite factuelle, achat Stripe, sièges, parrainage à l'activation
- [ ] **Phase 17: Inbox scellée** - Chiffrement par grant, déchiffrement lié au jeton actif, signature de l'expéditeur
- [ ] **Phase 18: Lancement public** - Chrome Web Store, revue juridique et anti-abus, annuaire Anthropic et transferts de fichiers MCP

## Phase Details

#### Phase 8: Réponse en retour et boutons Copier
**Goal:** En tant que destinataire d'un brief, je veux dire à mon Claude « réponds à Léa » et que ma réponse arrive chez elle dans le même fil, avec les mêmes protections qu'un brief ; et je veux copier en un clic la phrase d'installation, le texte d'un message et ses empreintes.
**Mode:** mvp
**Depends on**: v1.0 (phases 3, 4, 5 et 7 : envoi, garde de sortie, suivi, identité visuelle)
**Requirements**: REPLY-01, COPY-01
**Constraints**: I1 à I6. Une réponse est un envoi sortant comme un autre : elle passe par `registerRelayTool` (effet egress), la garde de sortie et les plafonds ; elle ne peut viser que l'expéditeur du brief d'origine, contact encore actif. La nouvelle exception de CSP est décidée page par page (précédent D81) : `script-src 'self'` pour un seul fichier de même origine, aucun script en ligne, aucun tiers.
**Success Criteria** (what must be TRUE):
  1. Après avoir lu le brief de Léa dans son Claude, Paul dit « réponds à Léa que… » ; la réponse est retenue (taint) et ne part qu'après la confirmation de Paul sur `/confirmer/:id`, texte exact et destinataire vérifié affichés.
  2. Léa voit la réponse rattachée au brief d'origine (même fil) sur `/messages`, sur `/envois` et dans `list_inbox` ; avant de l'accepter elle ne voit que des métadonnées vérifiées, puis son Claude la lit dans l'enveloppe non fiable assainie.
  3. Une réponse vers quelqu'un d'autre que l'expéditeur du brief, vers un contact supprimé ou bloqué, ou au-delà des plafonds est refusée avec un texte factuel ; rappel, expiration et blocage s'appliquent à la réponse comme à un brief, et le corpus d'injection rejoué sur le parcours de réponse ne produit ni envoi ni fuite.
  4. Sur `/installer`, la page d'un message (texte et empreintes SHA-256), `/premiers-pas` et `/partager`, un bouton « Copier » copie le texte exact et l'annonce aux lecteurs d'écran ; sans JavaScript, le champ « sélectionner puis copier » reste utilisable.
  5. Seules les pages qui portent un champ à copier servent `script-src 'self'` pour l'unique script de copie ; toutes les autres pages gardent la CSP du jalon 1, ce qu'un test vérifie route par route.
**Owner-dependent**: aucun compte externe. Contrôle porteur : réponse réelle depuis claude.ai web et mobile, bouton Copier sur un téléphone.
**Plans:** 8/8 plans executed (strictly sequential waves 1-8)
- [x] 08-01-PLAN.md — Wave 0 : interfaces v1 prouvées, migration 0015 (fil), modèle de contenu « réponse » partagé, journal
- [x] 08-02-PLAN.md — Contenu brief | réponse dans le cœur d'envoi (sceller, retenir, lire, confirmer) et `prepareReply`
- [x] 08-03-PLAN.md — Traceur : outil `reply_to_message`, golden, réponse retenue, variante « Confirmer cette réponse ? »
- [x] 08-04-PLAN.md — Fil visible : `list_inbox`, `list_sent`, `open_message`, `/messages`, `/messages/:id`, `/envois`, `/envois/:id`
- [x] 08-05-PLAN.md — Garde-fous des réponses : refus, plafonds, rappel / expiration / blocage, corpus rejoué, canari
- [x] 08-06-PLAN.md — Mécanisme Copier inerte : script `copier.js`, bouton masqué, CSP qui suit le contenu
- [x] 08-07-PLAN.md — Boutons Copier sur les pages (pas sur `/confirmer`) et preuve route par route
- [x] 08-08-PLAN.md — Clôture : smoke local réponse + script, vérification complète, contrôles porteur
**UI hint**: yes
**Research flag**: légère : modèle de fil (rattachement d'un message à un autre sans nouvelle surface d'injection), API Clipboard et repli sans JavaScript.

#### Phase 9: Partage de skills, tranche A
**Goal:** En tant qu'utilisateur, je veux envoyer une skill d'un seul fichier à un collègue et qu'il l'installe en connaissance de cause, sans qu'une skill reçue puisse jamais faire partir quoi que ce soit en silence.
**Mode:** mvp
**Depends on**: Phase 8
**Requirements**: SKILL-01
**Constraints**: I1 à I6, plus les mesures M1 à M14 de `research/SKILLS-SHARING.md` : contacts confirmés seulement (jamais dans une invitation), `SKILL.md` seul, frontmatter standard seulement, plafonds alignés sur Anthropic (100 Ko par fichier), noms réservés, manifeste SHA-256 attesté par le serveur (pas signé par l'expéditeur avant SEAL-01), aucune exécution ni rendu par HopBrief, contenu chiffré par le Vault et absent des journaux. Décision retenue (option recommandée de la recherche, question 3) : confirmation web de chaque envoi tant qu'une skill reçue est installée et non marquée retirée.
**Success Criteria** (what must be TRUE):
  1. Léa dit « envoie ma skill ton-de-marque à Paul » ou dépose un `SKILL.md` sur la page web ; elle confirme sur le web le texte exact et son empreinte avant le départ ; une skill hors format, trop grosse, au nom réservé ou portant des champs de pouvoir (`allowed-tools`, `hooks`, `shell`, lignes `!`) est refusée avec la règle nommée.
  2. Paul voit sur une page web hors de Claude l'expéditeur vérifié, le texte brut non rendu (caractères invisibles marqués), les signalements de l'analyse heuristique présentés comme « ne garantit rien » et un avertissement en français simple ; il installe ou refuse, et aucun outil du connecteur ne peut installer, activer ou accepter une skill.
  3. Après installation, Paul télécharge un `.zip` généré par le serveur et suit un guide d'import dans Claude qui annonce le nombre réel d'étapes.
  4. Tant que Paul a une skill reçue installée et non marquée « retirée de mon Claude », chaque envoi HopBrief de Paul est retenu et confirmé sur le web, ce qu'un test prouve à l'horloge simulée.
  5. Une nouvelle version arrive comme un nouveau message avec un diff et doit être réinstallée (jamais de mise à jour automatique) ; Léa peut retirer sa skill, Paul est prévenu avec les étapes pour la désactiver, et la page dit honnêtement ce que HopBrief ne peut pas retirer.
**Owner-dependent**: import réel du `.zip` sur claude.ai et Claude Code (captures du guide) ; ajouter la question 2.F / 1.G sur les skills au courriel Anthropic.
**Plans:** 10/10 plans executed (strictly sequential waves 1-10)
- [x] 09-01-PLAN.md — Wave 0 : interfaces prouvées, modèle de skill partagé (règles nommées, forme canonique v3), journal
- [x] 09-02-PLAN.md — Outils purs (signalements, diff de lignes, écrivain .zip « stored ») et migration 0016
- [x] 09-03-PLAN.md — La skill comme type de contenu dans le cœur d'envoi, `prepareSkill`, acceptation générique fermée aux skills
- [x] 09-04-PLAN.md — Traceur : outil `share_skill` (toujours retenu), golden, `/confirmer` variante skill, consignes d'installation
- [x] 09-05-PLAN.md — Dépôt web `/skills/envoyer`
- [x] 09-06-PLAN.md — Aperçu destinataire, installation atomique avec copie scellée, `/skills/:id`, `.zip` et guide d'import
- [x] 09-07-PLAN.md — Lectures et listes : `list_inbox`, `list_sent`, `open_message`, `/messages`, `/envois`, `/skills`
- [x] 09-08-PLAN.md — Retenue de chaque envoi tant qu'une skill reçue est installée, « marquer comme retirée », preuve à l'horloge simulée
- [x] 09-09-PLAN.md — Versions avec diff, remplacement à l'installation, retrait par l'expéditeur et e-mail, rotation des clés
- [x] 09-10-PLAN.md — Clôture : corpus rejoué, canari, `/securite`, smoke local, contrôles porteur
**UI hint**: yes
**Research flag**: faite (`research/SKILLS-SHARING.md`, tranche A) ; contrôle de légitimité npm d'une bibliothèque `.zip` « stored » seulement si nécessaire.

#### Phase 10: Confort des briefs
**Goal:** En tant qu'utilisateur régulier, je veux corriger un brief déjà envoyé, envoyer à une liste, suivre les actions avec l'accord du destinataire, envoyer un brief à lecture unique et partir d'un modèle, afin que HopBrief remplace vraiment mes .md copiés-collés.
**Mode:** mvp
**Depends on**: Phase 8 (modèle de fil)
**Requirements**: BRIEF-01, BRIEF-02, BRIEF-03, BRIEF-04, BRIEF-05
**Constraints**: I1 à I6. Une version et un envoi à une liste sont des envois sortants soumis à la garde de sortie et aux plafonds par destinataire ; une liste ne contient que des contacts confirmés et n'est jamais exposée en entier à Claude (pas d'outil qui liste le carnet) ; l'avancement des actions n'est visible par l'expéditeur qu'avec l'accord explicite du destinataire ; aucun nom de liste, de modèle ni contenu dans les journaux.
**Success Criteria** (what must be TRUE):
  1. Léa envoie une nouvelle version d'un brief : Paul voit dans le même fil ce qui a changé (différences ligne à ligne), et son Claude ne lit plus que la dernière version.
  2. Léa crée la liste « équipe marketing » avec ses contacts confirmés et envoie un brief à la liste : chaque membre reçoit son propre message, les plafonds comptent par destinataire, et un contact retiré ou bloqué ne reçoit rien.
  3. Léa joint des actions à suivre ; Paul choisit sur le web de partager ou non leur avancement, et Léa ne voit cet avancement qu'après son accord.
  4. Un brief « lecture unique » est annoncé comme tel avant l'envoi et avant la lecture, puis son contenu est effacé et illisible partout (web et Claude) après la première lecture.
  5. Léa choisit un modèle (passation de dossier, brief freelance, intégration) sur le web ou dans Claude, et le brief envoyé suit sa structure.
**Owner-dependent**: aucun compte externe ; le porteur valide le texte des trois modèles.
**Plans:** 12/12 plans executed (strictly sequential waves 1-12)
- [x] 10-01-PLAN.md — Wave 0 : interfaces prouvées, modèle partagé (actions et forme canonique v4, modèles, noms de liste), journal
- [x] 10-02-PLAN.md — Migration 0017 (listes, colonnes de message, reconstruction de pending_send) et nouveaux plafonds
- [x] 10-03-PLAN.md — Options d'un brief dans le cœur d'envoi (préparer, écrire, retenir, ouvrir, confirmer)
- [x] 10-04-PLAN.md — Traceur : options de `send_message`, outil `get_brief_template`, golden, mentions sur `/confirmer` et chez le destinataire
- [x] 10-05-PLAN.md — Lecture unique : lecture par Claude et sur le web, effacement, vues, rappel et expiration
- [x] 10-06-PLAN.md — Versions côté expéditeur : `prepareVersion`, outil `send_brief_version`, `/confirmer` avec différences
- [x] 10-07-PLAN.md — Versions côté destinataire : différences avant décision, acceptation qui efface les anciennes, seule la dernière version lue par Claude
- [x] 10-08-PLAN.md — Listes d'envoi sur le web (`/listes`, membres, renommer, supprimer)
- [x] 10-09-PLAN.md — Envoi à une liste : outil `send_to_list` toujours retenu, confirmation avec les membres, un message par membre sous les plafonds
- [x] 10-10-PLAN.md — Suivi des actions et accord du destinataire (web seulement), vue de l'expéditeur sous accord
- [x] 10-11-PLAN.md — Rédaction web `/briefs/nouveau` (contact ou liste, modèle, lecture unique, actions, nouvelle version)
- [x] 10-12-PLAN.md — Clôture : corpus rejoué, canari, `/securite`, consignes d'installation, smoke local, contrôles porteur
**UI hint**: yes
**Research flag**: légère : diff ligne à ligne sans dépendance, interaction entre lecture unique et rappel / expiration.

#### Phase 11: Autres IA
**Goal:** En tant que destinataire qui n'utilise pas Claude, je veux recevoir et lire un brief dans mon assistant (ChatGPT, Le Chat, Copilot ou Gemini) et en renvoyer un, avec les mêmes protections, afin que HopBrief marche quel que soit l'outil de mes interlocuteurs.
**Mode:** mvp
**Depends on**: Phase 8 (réponse dans les deux sens)
**Requirements**: MULTI-01, MULTI-02
**Constraints**: I1 à I6. Recherche d'abord (MULTI-01) : aucune surface n'est prise en charge avant d'avoir vérifié qu'elle respecte la porte d'acceptation, l'enveloppe non fiable et la garde de sortie. La conformité Claude du jalon 1 (19 tests) doit rester verte ; l'URL du connecteur ne change pas.
**Success Criteria** (what must be TRUE):
  1. Un relevé `MULTI-RESEARCH.md` documente, pour ChatGPT, Le Chat, Copilot et Gemini, la prise en charge des serveurs MCP distants, l'installation, les plans requis, l'OAuth (CIMD, DCR, URI de redirection), les limites de taille et le traitement du contenu non fiable, et conclut quelles surfaces sont prises en charge et pourquoi les autres ne le sont pas.
  2. Le serveur d'autorisation accepte les clients des IA retenues sans affaiblir la conformité Claude (suite de conformité toujours verte, nouvelles URI de redirection testées).
  3. Un destinataire sur une IA retenue ajoute le connecteur, accepte un brief sur le web puis le lit dans son assistant dans l'enveloppe non fiable ; il peut envoyer un brief vers un utilisateur de Claude, retenu et confirmé sur le web après une lecture.
  4. Le corpus d'injection rejoué contre le parcours de chaque IA retenue ne produit aucune acceptation, aucun envoi silencieux et aucune fuite.
  5. Les pages d'installation, l'accueil et `/securite` nomment honnêtement les assistants pris en charge et leurs limites.
**Owner-dependent**: comptes ChatGPT, Le Chat, Copilot et Gemini (plans payants si la recherche l'exige) pour les tests sur vraies surfaces. Après la recherche (`11-autres-ia/MULTI-RESEARCH.md`, 2026-12-03) : un espace ChatGPT Business dont le porteur est administrateur et un compte Le Chat (Free ou Pro) ; Copilot et Gemini ne sont pas retenus (pas de chemin en libre-service, ou réservé aux États-Unis et à l'anglais).
**Plans:** 1/7 plans executed (strictly sequential waves 1-7)
- [x] 11-01-PLAN.md — Wave 0 : interfaces prouvées, type d'assistant tiré de faits vérifiés, champs de schéma, journal
- [ ] 11-02-PLAN.md — OAuth des nouveaux clients : portée par défaut, type stocké au consentement, page de consentement, conformité multi-clients (conformité Claude intacte)
- [ ] 11-03-PLAN.md — Mots de l'assistant dans le texte destiné au modèle, égalité entre assistants, goldens inchangés
- [ ] 11-04-PLAN.md — « Assistants connectés » : `/appareils`, libellé de navigation, lien de l'installation
- [ ] 11-05-PLAN.md — Guides `/assistants`, `/assistants/chatgpt`, `/assistants/le-chat` et liens d'entrée
- [ ] 11-06-PLAN.md — Traceur entre assistants (MULTI-02), corpus rejoué par assistant, politique aveugle au type, Origin épinglé
- [ ] 11-07-PLAN.md — Clôture : `/securite`, FAQ de l'accueil, canari, smoke local, contrôles porteur, MULTI-01
**UI hint**: yes
**Research flag**: oui, obligatoire et en premier (MULTI-01).

#### Phase 12: Espace équipe
**Goal:** En tant qu'admin d'une entreprise, je veux créer un espace où mes collègues sont contacts entre eux sans validation une à une, retirer ou suspendre quelqu'un immédiatement et installer HopBrief pour toute l'organisation Claude, sans jamais pouvoir lire leurs briefs.
**Mode:** mvp
**Depends on**: Phase 10 (listes d'envoi)
**Requirements**: TEAM-01, TEAM-02, TEAM-05
**Constraints**: I1 à I6. L'appartenance à l'espace remplace la double validation seulement entre membres actifs du même espace ; l'admin ne voit jamais le contenu des briefs (décision du porteur du 2026-12-01) : aucune page, export ou outil ; toutes les protections du jalon 1 s'appliquent entre membres ; la facturation effective par siège arrive en phase 16 (PAY-03), la phase 12 compte et affiche les sièges.
**Success Criteria** (what must be TRUE):
  1. Une admin crée l'espace de son entreprise et invite par e-mail ou par liste ; les membres qui acceptent sont contacts entre eux sans validation une à une, et l'admin voit le nombre de sièges.
  2. Le retrait ou la suspension d'un membre par l'admin coupe immédiatement ses envois et ses lectures dans l'espace (outil et web), ce qu'un test prouve à l'horloge simulée.
  3. Aucune page, aucun export et aucun outil ne montre le contenu d'un brief à l'admin : un balayage de toutes les routes de l'espace avec une chaîne canari ne la trouve jamais.
  4. Les plafonds s'appliquent par membre, et la porte d'acceptation, l'enveloppe non fiable, le taint et la garde de sortie restent actifs entre membres d'un même espace.
  5. Le guide « installer HopBrief pour toute votre organisation Claude » donne à l'admin Team / Enterprise le nombre réel d'étapes pour ajouter le connecteur une fois pour tous.
**Owner-dependent**: un compte Claude Team ou Enterprise pour vérifier le guide d'organisation.
**Plans:** TBD
**UI hint**: yes
**Research flag**: ciblée : ajout d'un connecteur par l'Owner d'une organisation Claude, modèle de données espace / membres sans accès au contenu.

#### Phase 13: Fichiers
**Goal:** En tant qu'utilisateur, je veux joindre des fichiers et des dossiers à un brief, y compris depuis mon téléphone, et que le Claude du destinataire les lise page par page sans danger.
**Mode:** mvp
**Depends on**: Phase 10
**Requirements**: FILE-01, FILE-02
**Constraints**: I1 à I6 ; fichiers chiffrés avant écriture dans R2 (juridiction UE), plafonds de taille et de nombre, aucun nom de fichier ni contenu dans les journaux ; rappel, expiration et blocage effacent aussi les objets R2.
**Success Criteria** (what must be TRUE):
  1. Depuis un téléphone, Léa ouvre un lien de dépôt et ajoute des fichiers ou un dossier à un brief vers Paul ; les fichiers sont chiffrés avant écriture dans R2 et les plafonds sont annoncés avant l'envoi.
  2. Paul accepte sur le web après avoir vu le manifeste (noms affichés comme données, tailles, SHA-256) ; avant acceptation, Claude ne voit que des métadonnées.
  3. Le Claude de Paul lit le manifeste puis chaque fichier page par page (Markdown, code, texte extrait des PDF, images neutralisées ou décrites comme données), toujours dans l'enveloppe non fiable et sous les plafonds de réponse.
  4. Un rappel, une expiration ou un blocage efface aussi les objets R2 et leurs clés, et le balayage canari ne trouve aucun nom de fichier ni contenu dans les journaux.
**Owner-dependent**: R2 est activé sur le compte du porteur ; le compartiment en juridiction UE est créé par l'orchestrateur au déploiement.
**Plans:** TBD
**UI hint**: yes
**Research flag**: oui : extraction de texte PDF dans un Worker (CPU, dépendance), formats d'image, découpage paginé.

#### Phase 14: Extension Chrome
**Goal:** En tant que founder non technique, je veux voir mes contacts et mes messages à côté de claude.ai, être prévenu par un badge, ouvrir mes briefs dans Claude et envoyer en un clic, sans que l'extension pilote le site.
**Mode:** mvp
**Depends on**: Phase 13 (glisser-déposer de fichiers), Phase 8 (« Ouvrir dans Claude » et copie)
**Requirements**: EXT-01, EXT-02, EXT-03, EXT-04, EXT-05
**Constraints**: I2, I3, I5, I6 ; Manifest V3 ; permissions limitées à `storage`, `alarms`, `sidePanel` et aux hôtes `claude.ai` et `app.hopbrief.com` ; aucun code distant ; aucun endpoint interne de claude.ai ; aucune action sans clic de l'utilisateur ; secrets dans `chrome.storage`, jamais dans le `localStorage` de claude.ai.
**Success Criteria** (what must be TRUE):
  1. Sur claude.ai, l'utilisateur ouvre un panneau latéral qui montre ses contacts et sa boîte de réception, même si le DOM de claude.ai change.
  2. Un badge apparaît sur l'icône à l'arrivée d'un message (métadonnées seulement).
  3. « Ouvrir dans Claude » préremplit la phrase « Lis mes messages HopBrief. » et la copie dans le presse-papiers en secours.
  4. « Envoyer à… » et le glisser-déposer de fichiers préparent un envoi que l'utilisateur confirme ; la capture de la conversation affichée n'a lieu que sur clic explicite, avec un aperçu exact avant l'envoi.
  5. Des tests de bout en bout chargent l'extension dans Chromium et détectent une casse de l'ancrage sur claude.ai (bouton flottant de secours).
**Owner-dependent**: compte développeur Chrome Web Store (publication en phase 18 ; ici installation de test ou non répertoriée).
**Plans:** TBD
**UI hint**: yes
**Research flag**: ciblée : WXT, panneau latéral, connexion de l'extension au compte (cookie ou `launchWebAuthFlow`).

#### Phase 15: Équipe avancée et notifications entreprise
**Goal:** En tant qu'entreprise, je veux que mes salariés rejoignent l'espace par leur domaine, appliquer nos règles et être prévenus dans Slack ou Teams ; en tant qu'utilisateur d'iPhone, je veux des notifications sur l'écran d'accueil.
**Mode:** mvp
**Depends on**: Phase 12
**Requirements**: TEAM-03, TEAM-04, NOTIF-B2B-01, NOTIF-B2B-02, NOTIF-B2B-03, NOTIF-03
**Constraints**: I1 à I6 ; toute notification porte des métadonnées vérifiées seulement (jamais de contenu ni de nom choisi) ; le journal d'activité ne contient aucun contenu ; l'admin ne voit toujours pas les briefs.
**Success Criteria** (what must be TRUE):
  1. Si l'admin l'autorise, un salarié qui se connecte avec Google Workspace ou Microsoft 365 du bon domaine entre dans l'espace ; l'admin crée des listes de diffusion internes.
  2. L'admin fixe les règles de l'entreprise (envoi externe autorisé ou non, durée de conservation) et le serveur les applique ; il consulte un journal d'activité sans contenu, active le SSO, et un contrat de sous-traitance art. 28 est proposé.
  3. L'app Slack installée par l'admin envoie à chaque salarié, retrouvé par son e-mail professionnel, un message privé à l'arrivée d'un brief, avec des métadonnées vérifiées seulement ; le bot Teams fait de même.
  4. Un utilisateur colle son propre lien de notification (Slack, Teams ou Google Chat) et reçoit les mêmes notifications sans contenu.
  5. Sur iPhone, l'utilisateur installe HopBrief sur l'écran d'accueil et reçoit les notifications ; il peut désactiver et regrouper les e-mails d'arrivée.
**Owner-dependent**: app Slack (compte développeur et espace de test), app Microsoft Teams / Entra (tenant de test), Google Workspace de test, juriste pour le contrat art. 28.
**Plans:** TBD
**UI hint**: yes
**Research flag**: oui : Slack et Teams (installation par l'admin, recherche par e-mail), OIDC Google / Microsoft, Web Push sur iOS.

#### Phase 16: Monétisation
**Goal:** En tant que porteur, je veux que HopBrief se finance par des crédits et des sièges, sans jamais transformer les réponses des outils en publicité.
**Mode:** mvp
**Depends on**: Phase 12 (sièges), registre de crédits du jalon 1 (CRED-01)
**Requirements**: PAY-01, PAY-02, PAY-03, PAY-04
**Constraints**: aucun texte promotionnel ni lien de paiement dans les résultats d'outil (clause 4.C) ; webhook Stripe idempotent ; aucune donnée de carte chez HopBrief.
**Success Criteria** (what must be TRUE):
  1. Chaque compte voit sa dotation mensuelle de crédits ; une alerte prévient avant zéro ; à zéro, un envoi est mis en attente au lieu d'être perdu.
  2. Quand la limite est atteinte, l'outil renvoie une erreur factuelle « limite atteinte » avec un lien vers la page de compte, et un test de la surface d'outils prouve l'absence de texte promotionnel.
  3. L'utilisateur achète des crédits via Stripe Checkout et l'admin paie les sièges de son espace ; un webhook rejoué ne crédite qu'une fois.
  4. Un parrainage n'est récompensé qu'à l'activation réelle du filleul (premier brief envoyé et lu).
**Owner-dependent**: compte Stripe (éligibilité Managed Payments, sinon Stripe Tax), clés et secret de webhook.
**Plans:** TBD
**UI hint**: yes
**Research flag**: ciblée : Stripe Managed Payments, vérification de signature asynchrone dans un Worker.

#### Phase 17: Inbox scellée
**Goal:** En tant qu'utilisateur soucieux de confidentialité, je veux que mes briefs soient scellés pour moi seul et lisibles seulement par mon Claude connecté, avec la preuve de qui les a envoyés.
**Mode:** mvp
**Depends on**: Phase 14 (extension, clés de l'appareil)
**Requirements**: SEAL-01
**Constraints**: jamais « bout en bout » sur le canal connecteur ; promesse publique exacte ; I2, I3, I5.
**Success Criteria** (what must be TRUE):
  1. Un brief scellé est chiffré pour le destinataire (chiffrement par grant) et le serveur ne peut pas le lire au repos sans un jeton actif de ce destinataire.
  2. Révoquer un Claude connecté rend immédiatement les messages scellés illisibles par lui.
  3. La signature de l'expéditeur est vérifiée et son résultat est affiché au destinataire.
  4. `/securite` dit exactement ce qui change et ce qui ne change pas, sans le terme « bout en bout » pour la lecture par le connecteur.
**Owner-dependent**: aucun compte externe.
**Plans:** TBD
**UI hint**: yes
**Research flag**: oui : chiffrement par grant, `age-encryption`, signature Ed25519, perte d'appareil.

#### Phase 18: Lancement public
**Goal:** En tant que porteur, je veux ouvrir HopBrief au public : extension sur le Chrome Web Store, conformité juridique revue, protections anti-abus et connecteur dans l'annuaire Anthropic.
**Mode:** mvp
**Depends on**: Phases 14, 16 et 17
**Requirements**: PUB-01, PUB-02, PUB-03
**Constraints**: annotations d'outils et descriptions conformes à la politique d'annuaire ; aucune promotion dans les outils ; valeurs `LEGAL_*` remplies et dérogation `SITE_LEGAL_WAIVER` retirée avant l'ouverture.
**Success Criteria** (what must be TRUE):
  1. L'extension est publiée sur le Chrome Web Store et s'installe depuis sa fiche publique.
  2. Les documents RGPD sont revus par un juriste, les mentions légales sont complètes (dérogation retirée) et les outils anti-abus (signalement, suspension, limites) sont en place.
  3. Le connecteur est soumis à l'annuaire de connecteurs Anthropic avec ses annotations et la réponse écrite sur les clauses 1.G, 2.F et 4.C ; les transferts de fichiers MCP sont activés si le listing est accepté.
**Owner-dependent**: compte Chrome Web Store, soumission à l'annuaire Anthropic, juriste, valeurs `LEGAL_*`.
**Plans:** TBD
**UI hint**: yes
**Research flag**: ciblée : critères de revue de l'annuaire et des transferts de fichiers au moment de la soumission.

## Progress

**Execution Order:**
Phases execute in numeric order: 8 → 9 → 10 → 11 → 12 → 13 → 14 → 15 → 16 → 17 → 18

| Phase | Milestone | Plans Complete | Status | Completed |
|-------|-----------|----------------|--------|-----------|
| 8. Réponse en retour et boutons Copier | v2.0 | 8/8 | In Progress | - |
| 9. Partage de skills, tranche A | v2.0 | 10/10 | In Progress | - |
| 10. Confort des briefs | v2.0 | 12/12 | In Progress | - |
| 11. Autres IA | v2.0 | 1/7 | In Progress | - |
| 12. Espace équipe | v2.0 | 0/TBD | Not started | - |
| 13. Fichiers | v2.0 | 0/TBD | Not started | - |
| 14. Extension Chrome | v2.0 | 0/TBD | Not started | - |
| 15. Équipe avancée et notifications entreprise | v2.0 | 0/TBD | Not started | - |
| 16. Monétisation | v2.0 | 0/TBD | Not started | - |
| 17. Inbox scellée | v2.0 | 0/TBD | Not started | - |
| 18. Lancement public | v2.0 | 0/TBD | Not started | - |
