# Requirements: HopBrief

**Defined:** 2026-12-02 (périmètre validé par le porteur le 2026-12-01 ; COPY-01 ajouté le 2026-12-02)
**Milestone:** v2.0 Jalon 2
**Core Value:** Un brief envoyé par le Claude de A arrive, intact et lisible, dans le Claude de B en moins d'une minute et sans aucune manipulation technique — sans jamais devenir un vecteur d'attaque contre le Claude de B.

## v2.0 Requirements

Jalon 2 : HopBrief devient un échange à double sens utilisable au quotidien par des personnes et des équipes, puis il est monétisé et lancé publiquement. Les exigences du jalon 1 sont archivées dans `milestones/v1.0-REQUIREMENTS.md`.

**Invariants hérités du jalon 1 (non négociables, contraintes explicites des phases 8 à 12 et suivantes) :** contacts validés des deux côtés ; décision d'acceptation humaine hors modèle, sur métadonnées vérifiées seulement ; tout contenu tiers livré à Claude dans l'enveloppe non fiable (délimiteur aléatoire, assainissement) ; taint de lecture et garde de sortie (tout envoi après une lecture est confirmé par un humain sur le web) ; aucun contenu, jeton ou URL signée dans les journaux ; aucune action automatique à la réception ; aucun outil n'accepte, n'installe ni n'active quoi que ce soit.

### Réponse et copie

- [x] **REPLY-01**: Le destinataire d'un brief peut demander à son Claude d'y répondre ; la réponse part vers l'expéditeur rattachée au brief d'origine (même fil, visible comme telle sur le web et dans `list_inbox`), et arrive chez l'expéditeur avec les mêmes protections qu'un brief : métadonnées seules avant acceptation, enveloppe non fiable à la lecture, taint et confirmation web de la sortie, plafonds d'envoi
- [x] **COPY-01**: Boutons Copier sur l'installation, le message et les empreintes, via un script minimal de même origine autorisé par la CSP sans l'élargir au-delà du nécessaire (`script-src 'self'` sur les seules pages qui portent un champ à copier ; sans JavaScript, le champ « sélectionner puis copier » actuel reste utilisable)

### Partage de skills

- [x] **SKILL-01**: Un utilisateur envoie une skill d'un seul fichier (`SKILL.md`) à un contact confirmé, depuis son Claude ou une page de dépôt, après confirmation web du texte exact et de son empreinte ; le serveur refuse tout fichier hors format, hors plafonds, avec un nom réservé ou des champs donnant des pouvoirs (`allowed-tools`, `hooks`, `shell`…), en nommant la règle ; le destinataire voit sur le web l'expéditeur vérifié, le texte brut non rendu, les caractères invisibles marqués, les signalements heuristiques (« ne garantit rien ») et un avertissement simple, puis installe ou refuse ; l'installation donne un `.zip` généré par le serveur et un guide d'import ; aucun outil ne peut installer une skill ; une nouvelle version arrive comme un nouveau message avec un diff ; l'expéditeur peut la retirer ; tant qu'une skill reçue est installée et non marquée retirée, chaque envoi HopBrief du destinataire exige une confirmation web (tranche A de `research/SKILLS-SHARING.md`)

### Confort des briefs

- [x] **BRIEF-01**: L'expéditeur peut envoyer une nouvelle version d'un brief ; chez le destinataire elle remplace l'ancienne dans le même fil, avec ce qui a changé (différences ligne à ligne), et l'ancienne n'est plus proposée à la lecture par Claude
- [x] **BRIEF-02**: L'utilisateur peut créer une liste d'envoi nommée (« équipe marketing ») composée de ses contacts confirmés et envoyer un brief à la liste ; chaque destinataire reçoit son propre message, et les plafonds d'envoi s'appliquent par destinataire
- [x] **BRIEF-03**: L'expéditeur peut joindre des actions à suivre à un brief ; le destinataire choisit sur le web s'il partage leur avancement, et l'expéditeur ne voit cet avancement qu'avec cet accord
- [x] **BRIEF-04**: L'expéditeur peut marquer un brief « lecture unique » : après la première lecture (web ou Claude), le contenu est effacé et le brief ne peut plus être rouvert, ce que l'expéditeur et le destinataire voient avant l'envoi et avant la lecture
- [x] **BRIEF-05**: L'utilisateur choisit un modèle de brief (passation de dossier, brief freelance, intégration) sur le web ou dans Claude, et le brief envoyé suit la structure du modèle

### Autres IA

- [x] **MULTI-01**: Un relevé de recherche documente, pour ChatGPT, Le Chat, Copilot et Gemini : la prise en charge des serveurs MCP distants, l'installation, les plans requis, l'OAuth (CIMD, DCR, URI de redirection), les limites de taille, et le traitement du contenu non fiable ; il conclut quelles surfaces HopBrief prend en charge
- [x] **MULTI-02**: Un destinataire qui utilise une autre IA prise en charge reçoit et lit un brief envoyé depuis Claude, et peut en envoyer un vers un utilisateur de Claude, avec la même porte d'acceptation, la même enveloppe non fiable et la même garde de sortie

### Espace équipe

- [ ] **TEAM-01**: Une entreprise crée un espace ; l'admin invite par e-mail ou par liste ; les membres sont contacts entre eux sans validation un à un ; le retrait d'un membre coupe immédiatement ses envois et lectures dans l'espace ; l'admin voit le nombre de sièges (la facturation effective par siège est branchée avec PAY-03)
- [ ] **TEAM-02**: Un guide « installer HopBrief pour toute votre organisation Claude » explique à l'admin Team / Enterprise comment ajouter le connecteur une fois pour l'organisation, avec le nombre réel d'étapes
- [ ] **TEAM-03**: L'admin peut autoriser l'entrée automatique par domaine via une connexion Google Workspace ou Microsoft 365, créer des listes de diffusion internes et activer les notifications Slack / Teams au niveau de l'entreprise
- [ ] **TEAM-04**: L'admin fixe des règles par entreprise (envoi externe autorisé ou non, durée de conservation), consulte un journal d'activité sans contenu, active le SSO, et un contrat de sous-traitance RGPD (art. 28) est proposé
- [ ] **TEAM-05**: L'admin ne voit jamais le contenu des briefs (aucune page, aucun export, aucun outil) ; toutes les protections existantes s'appliquent dans l'espace ; des plafonds s'appliquent par membre ; l'admin peut suspendre un membre immédiatement

### Fichiers

- [ ] **FILE-01**: L'utilisateur envoie des fichiers et des dossiers par un lien de dépôt web (fonctionne sur mobile), rattachés à un brief vers un contact confirmé ; les fichiers sont chiffrés avant écriture dans R2 et soumis à des plafonds de taille et de nombre
- [ ] **FILE-02**: Les fichiers reçus sont ingérés (Markdown, code, images, texte extrait des PDF) avec un manifeste (nom, taille, SHA-256) ; Claude lit le manifeste puis chaque fichier page par page, toujours dans l'enveloppe non fiable

### Extension Chrome

- [ ] **EXT-01**: L'utilisateur voit ses contacts et sa boîte de réception dans un panneau latéral sur claude.ai
- [ ] **EXT-02**: L'extension affiche un badge à l'arrivée d'un message (métadonnées seulement)
- [ ] **EXT-03**: Un bouton « Ouvrir dans Claude » préremplit la phrase magique « Lis mes messages HopBrief. » et la copie dans le presse-papiers en secours
- [ ] **EXT-04**: Un bouton « Envoyer à… » et le glisser-déposer de fichiers sur claude.ai préparent un envoi que l'utilisateur confirme
- [ ] **EXT-05**: Sur clic explicite, l'extension capture la conversation affichée, montre un aperçu exact, et ne l'envoie qu'après confirmation

### Notifications entreprise et mobile

- [ ] **NOTIF-B2B-01**: Une app Slack installée par l'admin de l'entreprise envoie à chaque salarié (retrouvé par son e-mail professionnel) un message privé à l'arrivée d'un brief, avec des métadonnées vérifiées seulement
- [ ] **NOTIF-B2B-02**: Un bot Microsoft Teams installé par l'admin fait de même, avec les mêmes règles
- [ ] **NOTIF-B2B-03**: Un utilisateur peut coller son propre lien de notification (webhook Slack, Teams ou Google Chat) et recevoir les mêmes notifications sans contenu
- [ ] **NOTIF-03**: Sur iPhone, l'utilisateur installe HopBrief sur l'écran d'accueil (PWA) et reçoit les notifications ; il peut désactiver et regrouper les e-mails d'arrivée

### Monétisation

- [ ] **PAY-01**: Chaque compte reçoit une dotation mensuelle de crédits ; une alerte prévient avant zéro ; à zéro, un envoi est mis en attente au lieu d'être perdu
- [ ] **PAY-02**: Quand la limite est atteinte, l'outil renvoie une erreur factuelle « limite atteinte » avec un lien vers la page de compte, sans texte promotionnel ni lien de paiement
- [ ] **PAY-03**: L'utilisateur achète des crédits via Stripe Checkout (et l'admin d'un espace paie ses sièges) ; un webhook idempotent crédite le registre
- [ ] **PAY-04**: Un parrainage est récompensé seulement à l'activation réelle du filleul (premier brief envoyé et lu)

### Confidentialité renforcée

- [ ] **SEAL-01**: Inbox scellée : contenu chiffré pour le destinataire (chiffrement par grant), déchiffrement lié au jeton actif du connecteur, signature de l'expéditeur vérifiée ; la page sécurité dit exactement ce qui change

### Lancement public

- [ ] **PUB-01**: L'extension est publiée sur le Chrome Web Store
- [ ] **PUB-02**: Les documents RGPD sont revus par un juriste et des outils anti-abus (signalement, suspension, limites) sont en place avant l'ouverture publique
- [ ] **PUB-03**: Le connecteur est soumis à l'annuaire de connecteurs Anthropic, avec les transferts de fichiers MCP

## Écarts connus reportés du jalon 1 (hors traçabilité)

À la charge du porteur, non bloquants, suivis dans WINDOWS.md et `milestones/v1.0-REQUIREMENTS.md` :

- **PLAT-01** — mesures sur vrais comptes (Free neuf et payant, mobile, Desktop, Claude Code ; 24 h ; étapes d'installation ; `claude.ai/new?q=` ; rendu des images), puis `SPIKE_TOOLS` à off et redéploiement. Les phases 9, 11 et 14 réutilisent ces mesures quand elles existent.
- Contrôles « OWNER CHECK PENDING » sur appareils réels, relecture juridique et valeurs `LEGAL_*` (retrait de `SITE_LEGAL_WAIVER`, ouverture des invitations), réponse écrite d'Anthropic sur les clauses 1.G, 2.F et 4.C.

## Future Requirements

Reconnu, hors du jalon 2.

- **FILE-03**: Téléchargement de l'original par l'humain (fichiers reçus)
- **SKILL-02**: Skills servies par le connecteur via l'extension MCP Skills, seulement celles installées sur le web, version figée, après un spike sur vrais comptes (tranche B)
- **SKILL-03**: Skills multi-fichiers et scripts signalés, jamais exécutés par HopBrief (tranche C, après les fichiers)

## Out of Scope

| Feature | Reason |
|---------|--------|
| Écriture directe dans un Projet claude.ai | Impossible via MCP ; exigerait l'API interne non documentée (CGU, fragilité) |
| Mention « chiffré de bout en bout » sur le canal connecteur | Le serveur déchiffre à la lecture ; l'inbox scellée réduit cette fenêtre sans la supprimer |
| Conversation autonome Claude ↔ Claude | Risque d'injection en chaîne ; la réponse en retour garde un humain à chaque étape |
| Utilisation des endpoints internes de claude.ai | CGU Anthropic, cassable à chaque mise à jour ; l'extension n'utilise que le DOM visible et le préremplissage |
| Lien de paiement ou promotion dans les résultats d'outil | Politique d'annuaire (clause 4.C) et habitue à cliquer sur des liens injectés |
| Ingestion automatique d'un message, d'une skill ou d'un fichier reçu | Contournerait la porte d'acceptation humaine |
| Outil `export_conversation` | Clause 1.G de la politique d'annuaire ; capture réservée à l'extension sur clic (EXT-05) |
| Annuaire public d'utilisateurs | Vie privée et spam |
| Installer ou activer une skill dans les réglages Claude à la place de l'utilisateur | Aucune API officielle, CGU |
| Mise à jour automatique d'une skill partagée | Vecteur de « rug pull » |
| Écriture d'une skill dans `~/.claude/skills` par le connecteur | Une skill locale garde des pouvoirs (shell, hooks, outils pré-approuvés) |
| Lecture du contenu des briefs par l'admin d'un espace | Décision du porteur du 2026-12-01 (TEAM-05) |

## Traceability

Which phases cover which requirements. Updated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|
| REPLY-01 | Phase 8 | Complete |
| COPY-01 | Phase 8 | Complete |
| SKILL-01 | Phase 9 | Complete |
| BRIEF-01 | Phase 10 | Complete |
| BRIEF-02 | Phase 10 | Complete |
| BRIEF-03 | Phase 10 | Complete |
| BRIEF-04 | Phase 10 | Complete |
| BRIEF-05 | Phase 10 | Complete |
| MULTI-01 | Phase 11 | Complete |
| MULTI-02 | Phase 11 | Complete |
| TEAM-01 | Phase 12 | Pending |
| TEAM-02 | Phase 12 | Pending |
| TEAM-05 | Phase 12 | Pending |
| FILE-01 | Phase 13 | Pending |
| FILE-02 | Phase 13 | Pending |
| EXT-01 | Phase 14 | Pending |
| EXT-02 | Phase 14 | Pending |
| EXT-03 | Phase 14 | Pending |
| EXT-04 | Phase 14 | Pending |
| EXT-05 | Phase 14 | Pending |
| TEAM-03 | Phase 15 | Pending |
| TEAM-04 | Phase 15 | Pending |
| NOTIF-B2B-01 | Phase 15 | Pending |
| NOTIF-B2B-02 | Phase 15 | Pending |
| NOTIF-B2B-03 | Phase 15 | Pending |
| NOTIF-03 | Phase 15 | Pending |
| PAY-01 | Phase 16 | Pending |
| PAY-02 | Phase 16 | Pending |
| PAY-03 | Phase 16 | Pending |
| PAY-04 | Phase 16 | Pending |
| SEAL-01 | Phase 17 | Pending |
| PUB-01 | Phase 18 | Pending |
| PUB-02 | Phase 18 | Pending |
| PUB-03 | Phase 18 | Pending |

**Coverage:**
- v2.0 requirements: 34 total
- Mapped to phases: 34
- Unmapped: 0

---
*Requirements defined: 2026-12-02*
*Last updated: 2026-12-02 after milestone v2.0 roadmap creation (traceability filled)*
