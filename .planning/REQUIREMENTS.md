# Requirements: Relay (nom provisoire)

**Defined:** 2026-11-27
**Core Value:** Un brief envoyé par le Claude de A arrive, intact et lisible, dans le Claude de B en moins d'une minute et sans aucune manipulation technique — sans jamais devenir un vecteur d'attaque contre le Claude de B.

## v1 Requirements

Jalon 1 : cœur de valeur sur toutes les surfaces (claude.ai web, mobile, Desktop, Claude Code), sans extension. Critère de succès : le porteur et 2-3 contacts l'utilisent chaque semaine à la place des .md copiés-collés.

### Plateforme et décisions irréversibles

- [ ] **PLAT-01**: Un connecteur de test (outil `ping` + OAuth complet) fonctionne sur claude.ai web (compte Free neuf et compte payant), app mobile, Desktop et Claude Code, et les limites réelles sont mesurées et consignées (taille/fidélité d'un argument d'outil, étapes d'installation, `claude.ai/new?q=`, synchronisation mobile, rendu des images Markdown)
- [x] **PLAT-02**: Le nom commercial (sans « Claude » ni « Anthropic ») et le domaine de production définitif sont fixés avant le premier utilisateur externe
- [x] **PLAT-03**: Une formulation de confidentialité unique est rédigée et publiée sur une page sécurité, sans le terme « bout en bout »
- [x] **PLAT-04**: Les données (base, fichiers) sont hébergées en région Union européenne ; les journaux ne sont pas persistés par le service (Workers Logs désactivés, aucun export) — lecture validée par le porteur le 2026-12-01

### Compte et connecteur

- [x] **AUTH-01**: L'utilisateur peut créer un compte sans mot de passe (Google ou code / lien par e-mail)
- [x] **AUTH-02**: L'utilisateur peut ajouter le connecteur à son Claude via une page d'installation guidée (lien de préremplissage officiel, captures d'écran, nombre d'étapes annoncé honnêtement)
- [x] **AUTH-03**: L'utilisateur autorise le connecteur via un écran de consentement qui nomme son compte en clair
- [x] **AUTH-04**: La connexion du connecteur persiste au moins 24 heures et à travers les redémarrages sans redemander d'autorisation
- [x] **AUTH-05**: L'utilisateur peut voir la liste des Claude connectés à son compte et en révoquer un

### Contacts

- [x] **CONT-01**: L'utilisateur peut inviter un utilisateur existant comme contact via un lien ; le contact n'existe qu'après acceptation des deux côtés
- [x] **CONT-02**: L'utilisateur peut supprimer ou bloquer un contact
- [x] **CONT-03**: Quand le destinataire nommé est ambigu, la résolution se fait côté serveur et Claude fait choisir parmi les candidats ; aucun outil ne liste tout le carnet

### Envoi

- [x] **SEND-01**: L'utilisateur peut dire à son Claude « envoie ce brief à <contact> » depuis n'importe quelle surface et le texte / Markdown est envoyé
- [x] **SEND-02**: Le brief envoyé suit une structure de passation (objectif, contexte, décisions, contraintes, questions ouvertes)
- [x] **SEND-03**: L'expéditeur reçoit un reçu (identifiant, taille, empreinte SHA-256) ; un renvoi du même message ne crée pas de doublon (idempotence)
- [x] **SEND-04**: L'expéditeur voit le statut livré / accepté / lu et peut rappeler un message pas encore lu
- [x] **SEND-05**: Les envois sont soumis à des plafonds de débit et de diffusion par compte

### Réception

- [x] **RECV-01**: Le destinataire reçoit une notification e-mail à l'arrivée d'un message
- [x] **RECV-02**: Le destinataire voit l'aperçu du message sur une page web hors de Claude et peut l'accepter ou le refuser
- [x] **RECV-03**: Aucun outil du connecteur ne peut accepter un message ; avant acceptation, Claude ne voit que des métadonnées produites par le serveur
- [x] **RECV-04**: Après acceptation, le destinataire peut dire « lis mes messages » et son Claude liste puis lit le contenu
- [x] **RECV-05**: Le contenu lu par Claude est enveloppé comme donnée non fiable (délimiteur aléatoire) et assaini (caractères invisibles, images et liens Markdown neutralisés)
- [x] **RECV-06**: Le destinataire peut lire et copier le message sur le web sans connecteur (repli de lecture)
- [x] **RECV-07**: Les messages expirent par défaut après un délai fixé

### Sécurité

- [x] **SEC-01**: Le contenu des messages est chiffré au repos (frontière Vault unique, clé par message, enveloppes de clés multiples) et n'apparaît jamais dans les journaux
- [x] **SEC-02**: Après lecture d'un contenu tiers, tout envoi sortant exige une confirmation humaine hors du modèle, imposée par le serveur

### Invitation par lien magique

- [x] **INV-01**: Envoyer à une adresse sans compte crée une invitation avec message retenu ; l'expéditeur transmet lui-même le lien (WhatsApp, e-mail)
- [x] **INV-02**: L'invité ne voit que des métadonnées vérifiées tant qu'il n'a pas prouvé le contrôle de l'adresse invitée
- [x] **INV-03**: L'acceptation par l'invité crée son compte et le contact mutuel, puis le guide jusqu'à l'installation du connecteur (avec lecture web si l'installation est impossible)
- [x] **INV-04**: Les invitations sont soumises à un plafond quotidien par compte

### Notifications sans e-mail

- [x] **NOTIF-01**: L'utilisateur est prévenu dans Claude des messages en attente : phrase à copier dans les préférences Claude depuis la page d'installation, et ligne factuelle « N message(s) en attente » dans les réponses des outils HopBrief (métadonnées vérifiées seulement)
- [x] **NOTIF-02**: L'utilisateur active en un clic des notifications du navigateur sur ordinateur (Web Push) ; un brief reçu déclenche une notification sans contenu, et un clic ouvre la page de décision

### Identité visuelle

- [x] **BRAND-01**: L'application porte une identité visuelle HopBrief (logo, thème sombre par défaut et clair, typographie et hiérarchie inspirées de Linear, couleur teal) sur toutes ses pages
- [x] **BRAND-02**: Une page d'accueil `hopbrief.com` présente le produit et mène à l'application, sans ressource distante ni script tiers

### Crédits

- [x] **CRED-01**: Chaque envoi est inscrit dans un registre de crédits en ajout seul (sans blocage en v1) et l'utilisateur voit son compteur

## v2 Requirements

Jalon 2. Reconnu mais hors de la roadmap actuelle.

### Extension Chrome

- **EXT-01**: L'utilisateur voit ses contacts et sa boîte de réception dans un side panel sur claude.ai
- **EXT-02**: L'extension affiche un badge à l'arrivée d'un message
- **EXT-03**: Bouton « Ouvrir dans Claude » (préremplissage tenté + copie presse-papiers)
- **EXT-04**: Bouton « Envoyer à… » et glisser-déposer de fichiers
- **EXT-05**: Capture de la conversation affichée sur clic explicite avec aperçu

### Fichiers

- **FILE-01**: Envoi de fichiers et dossiers via un lien de dépôt web (fonctionne sur mobile)
- **FILE-02**: Ingestion (Markdown, code, images, texte extrait des PDF), manifeste et lecture paginée par Claude
- **FILE-03**: Téléchargement de l'original par l'humain

### Monétisation

- **PAY-01**: Dotation mensuelle de crédits, alerte avant zéro, envoi mis en attente à zéro
- **PAY-02**: Erreur factuelle « limite atteinte » avec un lien vers la page de compte
- **PAY-03**: Achat de crédits via Stripe Checkout
- **PAY-04**: Parrainage récompensé à l'activation réelle

### Notifications entreprise

- **NOTIF-B2B-01**: App Slack installée par l'admin de l'entreprise ; message privé du bot à chaque salarié (retrouvé par son e-mail pro), métadonnées vérifiées seulement
- **NOTIF-B2B-02**: Bot Microsoft Teams installé par l'admin (même règles)
- **NOTIF-B2B-03**: Option « lien de notification perso » (webhook Slack / Teams / Google Chat) pour les utilisateurs à l'aise
- **NOTIF-03**: Notification sur iPhone via l'écran d'accueil (PWA) ; e-mails désactivables et regroupés

### Réponse en retour (priorité 1 du jalon 2, validée le 2026-12-01)

- **REPLY-01**: Le destinataire répond à un brief depuis son Claude ; la réponse arrive chez l'expéditeur dans le même fil, avec les mêmes protections que le brief (contenu non fiable, aperçu, taint)

### Partage de skills (validé le 2026-12-01, après REPLY-01)

- **SKILL-01**: Un collègue envoie un skill d'un seul fichier à un contact ; installation après aperçu explicite, chaque envoi HopBrief confirmé tant qu'un skill reçu est installé (voir `research/SKILLS-SHARING.md`, tranche A)

### Autres IA (validé le 2026-12-01, obligatoire, recherche d'abord)

- **MULTI-01**: Recherche des surfaces MCP des autres assistants (ChatGPT, Le Chat, Copilot, Gemini) : installation, plans, OAuth, traitement du contenu non fiable
- **MULTI-02**: Un destinataire sur une autre IA reçoit et lit un brief envoyé depuis Claude (et inversement), sans affaiblir les protections contre l'injection

### Espace équipe (validé le 2026-12-01)

- **TEAM-01**: Une entreprise crée un espace ; l'admin invite par e-mail ou liste ; les membres sont contacts entre eux sans validation un à un ; retrait d'un membre immédiat ; facturation par siège
- **TEAM-02**: Guide « installer HopBrief pour toute votre organisation Claude » (connecteur ajouté une fois par l'admin Team/Enterprise)
- **TEAM-03**: Entrée automatique par domaine via connexion Google Workspace ou Microsoft 365 (si l'admin l'autorise), listes de diffusion internes, notifications Slack/Teams au niveau de l'entreprise
- **TEAM-04**: Règles par entreprise (envoi externe autorisé ou non, durée de conservation), journal d'activité sans contenu, SSO, contrat de sous-traitance RGPD (art. 28)
- **TEAM-05**: L'admin ne voit jamais le contenu des briefs ; protections existantes conservées, plafonds par membre, suspension immédiate par l'admin

### Confort des briefs (validé le 2026-12-01)

- **BRIEF-01**: Nouvelle version d'un brief qui remplace l'ancienne chez le destinataire, avec ce qui a changé
- **BRIEF-02**: Listes d'envoi (« équipe marketing »)
- **BRIEF-03**: Suivi des actions du brief, avec l'accord du destinataire
- **BRIEF-04**: Brief à lecture unique
- **BRIEF-05**: Modèles de brief (passation de dossier, brief freelance, intégration)

### Confidentialité renforcée

- **SEAL-01**: Inbox scellée (chiffrement par grant, déchiffrement lié au jeton actif, signature de l'expéditeur)

### Lancement public

- **PUB-01**: Publication Chrome Web Store
- **PUB-02**: Documents RGPD revus par un juriste, outils anti-abus
- **PUB-03**: Soumission à l'annuaire de connecteurs Anthropic, transferts de fichiers MCP

## Out of Scope

| Feature | Reason |
|---------|--------|
| Écriture directe dans un Projet claude.ai | Impossible via MCP ; exigerait l'API interne non documentée (CGU, fragilité) |
| Mention « chiffré de bout en bout » sur le canal connecteur | Le serveur déchiffre à la lecture ; promesse fausse (précédent Zoom / FTC) |
| Conversation autonome Claude ↔ Claude | Risque d'injection en chaîne, pas d'humain dans la boucle |
| Utilisation des endpoints internes de claude.ai | CGU Anthropic, cassable à chaque mise à jour |
| Lien de paiement ou promotion dans les résultats d'outil | Politique d'annuaire (clause 4.C) et habitue à cliquer sur des liens injectés |
| Ingestion automatique d'un message reçu | Contournerait la porte d'acceptation humaine |
| Outil `export_conversation` | Clause 1.G de la politique d'annuaire ; capture réservée à l'extension sur clic |
| Annuaire public d'utilisateurs | Vie privée et spam |
| Autres IA (ChatGPT, Gemini…) | v1 centrée sur Claude ; piste future |

## Traceability

Which phases cover which requirements. Updated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|
| PLAT-01 | Phase 1 | Pending |
| PLAT-02 | Phase 1 | Complete |
| PLAT-03 | Phase 1 | Complete |
| PLAT-04 | Phase 1 | Complete |
| AUTH-01 | Phase 2 | Complete |
| AUTH-02 | Phase 2 | Complete |
| AUTH-03 | Phase 2 | Complete |
| AUTH-04 | Phase 2 | Complete |
| AUTH-05 | Phase 2 | Complete |
| CONT-01 | Phase 3 | Complete |
| CONT-02 | Phase 5 | Complete |
| CONT-03 | Phase 3 | Complete |
| SEND-01 | Phase 3 | Complete |
| SEND-02 | Phase 3 | Complete |
| SEND-03 | Phase 3 | Complete |
| SEND-04 | Phase 5 | Complete |
| SEND-05 | Phase 4 | Complete |
| RECV-01 | Phase 3 | Complete |
| RECV-02 | Phase 3 | Complete |
| RECV-03 | Phase 4 | Complete |
| RECV-04 | Phase 4 | Complete |
| RECV-05 | Phase 4 | Complete |
| RECV-06 | Phase 3 | Complete |
| RECV-07 | Phase 5 | Complete |
| SEC-01 | Phase 3 | Complete |
| SEC-02 | Phase 4 | Complete |
| INV-01 | Phase 6 | Complete |
| INV-02 | Phase 6 | Complete |
| INV-03 | Phase 6 | Complete |
| INV-04 | Phase 6 | Complete |
| CRED-01 | Phase 3 | Complete |
| NOTIF-01 | Phase 04.1 | Complete |
| NOTIF-02 | Phase 04.1 | Complete |
| BRAND-01 | Phase 7 | Complete |
| BRAND-02 | Phase 7 | Complete |

**Coverage:**
- v1 requirements: 35 total
- Mapped to phases: 35
- Unmapped: 0

---
*Requirements defined: 2026-11-27*
*Last updated: 2026-11-27 after roadmap creation (traceability filled)*
