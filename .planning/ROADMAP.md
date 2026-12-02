# Roadmap: Relay (nom provisoire)

## Overview

Le jalon 1 livre le cœur de valeur sur toutes les surfaces Claude (claude.ai web, app mobile, Desktop, Claude Code), sans extension Chrome. On commence par mesurer la plateforme sur de vrais comptes et figer les choix irréversibles (nom, domaine, région, promesse de confidentialité). On branche ensuite le compte et le connecteur. La boucle centrale arrive en trois tranches verticales : un brief part du Claude de A et se lit sur le web, puis il se lit dans le Claude de B avec toutes les défenses contre l'injection de prompt, puis chacun suit et maîtrise ses messages. Le lien magique ouvre le service au-delà du cercle de confiance : il vient en dernier et peut glisser sans bloquer le critère de succès (le porteur et 2-3 contacts l'utilisent chaque semaine à la place des .md copiés-collés). Le jalon 2 (extension, fichiers, paiement, inbox scellée, annuaire) correspond aux exigences v2 de REQUIREMENTS.md et n'est pas phasé ici.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order.

- [ ] **Phase 1: Spike de plateforme et choix fondateurs** - Connecteur de test sur toutes les surfaces, limites réelles mesurées ; nom, domaine, région UE et promesse de confidentialité figés
- [ ] **Phase 2: Compte et connecteur** - Compte sans mot de passe, installation guidée, consentement nominatif, connexion durable et révocable
- [ ] **Phase 3: Envoi de brief entre contacts** - Contacts mutuels, brief structuré envoyé depuis Claude avec reçu, e-mail, acceptation et lecture sur le web, contenu chiffré
- [ ] **Phase 4: Lecture dans Claude sans danger** - « Lis mes messages » dans Claude, porte d'acceptation hors modèle, enveloppe non fiable, confirmation de sortie, plafonds d'envoi
- [ ] **Phase 04.1: Notifications sans e-mail**
- [ ] **Phase 5: Suivi, rappel et blocage** - Statuts livré / accepté / lu, rappel d'un message non lu, expiration, suppression et blocage de contact
- [ ] **Phase 6: Invitation par lien magique** - Envoi à un non-inscrit, preuve d'adresse, création du compte et du contact, lecture web de repli, plafond quotidien
- [ ] **Phase 7: Identité visuelle et page d'accueil**

## Phase Details

### Phase 1: Spike de plateforme et choix fondateurs
**Goal:** En tant que porteur du projet, je veux tester un connecteur sur chaque surface Claude et figer les choix irréversibles, afin de bâtir sur du vérifié.
**Mode:** mvp
**Depends on**: Nothing (first phase)
**Requirements**: PLAT-01, PLAT-02, PLAT-03, PLAT-04
**Success Criteria** (what must be TRUE):
  1. Le porteur ajoute le connecteur de test sur claude.ai web (compte Free neuf et compte payant), sur l'app mobile, sur Desktop et dans Claude Code, se connecte via OAuth et obtient une réponse de l'outil `ping` sur chacune de ces surfaces.
  2. Un relevé consigne, chiffres à l'appui, la taille et la fidélité d'un argument d'outil (5 000, 20 000 et 50 000 caractères), le nombre réel d'étapes d'installation, le comportement de `claude.ai/new?q=`, la synchronisation du connecteur vers le mobile et le rendu des images Markdown dans un résultat d'outil.
  3. Le nom commercial (sans « Claude » ni « Anthropic ») est choisi, le domaine de production définitif est enregistré et l'URL définitive du connecteur est fixée.
  4. Une page sécurité publique, sur ce domaine, affiche la formulation unique de confidentialité, sans le terme « bout en bout ».
  5. La base et le stockage de fichiers sont créés en juridiction Union européenne et les journaux ne sont pas persistés par le service, ce qui se vérifie dans la configuration de l'hébergeur (lecture validée par le porteur le 2026-12-01).
**Plans:** 7/7 plans executed

Plans:
**Wave 1**
- [x] 01-01-PLAN.md — Contrôle de légitimité des paquets avant installation, échafaudage pnpm + configuration du Worker (journaux non persistés), démarrage dans workerd derrière le point unique de journalisation (vague 1)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 01-02-PLAN.md — Traceur : Worker OAuth (CIMD + DCR, PKCE) + MCP `ping`, aucune donnée personnelle dans KV, fumée HTTP réelle contre `wrangler dev` (vague 2)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 01-03-PLAN.md — Suite de conformité Claude (découverte, CIMD avec récupération du document intercepté, redirections, PKCE, rotation des jetons, deux époques du protocole), sans test marqué en échec attendu (vague 3)

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 01-04-PLAN.md — Sonde d'image Markdown sur D1 + page de résultat, D1 et R2 déclarés en juridiction UE (vague 4, après 01-03)

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 01-05-PLAN.md — `measure_text` 5k/20k/50k, paquet partagé, corpus publics et empreintes de référence (vague 5)

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 01-06-PLAN.md — Page `/securite` (formulation unique au futur), étape de fumée, SPIKE-LOG et courriel Anthropic (vague 6)

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 01-07-PLAN.md — Nom, domaine et URL définitive (décision), compte Cloudflare, validation de la lecture « journaux non persistés », déploiement UE sans hôte provisoire avec preuve automatique de juridiction, et mesures sur vrais comptes en fin de phase (vague 7)
**UI hint**: yes
**Research flag**: oui, la phase est elle-même la recherche (limites non documentées mesurées sur de vrais comptes). Écrire à `mcp-review@anthropic.com` dès cette phase pour obtenir une lecture écrite des clauses 1.G et 4.C de la politique d'annuaire.

### Phase 2: Compte et connecteur
**Goal:** En tant que founder non technique, je veux créer mon compte et brancher le connecteur à mon Claude en quelques étapes guidées, afin qu'il me reconnaisse durablement.
**Mode:** mvp
**Depends on**: Phase 1
**Requirements**: AUTH-01, AUTH-02, AUTH-03, AUTH-04, AUTH-05
**Success Criteria** (what must be TRUE):
  1. Un nouvel utilisateur crée son compte sans mot de passe, avec Google ou avec un code / lien reçu par e-mail.
  2. Depuis la page d'installation (lien de préremplissage officiel, captures d'écran, nombre d'étapes annoncé honnêtement), un utilisateur non technique ajoute le connecteur à son Claude, voit un écran de consentement qui nomme son compte en clair, puis son Claude lui confirme à quel compte il est relié.
  3. 24 heures plus tard, et après redémarrage du navigateur ou de l'app, le connecteur répond toujours sans redemander d'autorisation.
  4. L'utilisateur voit sur le web la liste des Claude connectés à son compte et en révoque un ; ce Claude perd l'accès et doit se reconnecter.
**Plans:** 8/8 plans executed

Plans:
**Wave 1**
- [x] 02-01-PLAN.md — Contrôle de légitimité (better-auth, kysely, polices Geist), Better Auth sur D1 (migration 0002, fabrique, configuration de la phase), traceur connexion par code au niveau bibliothèque, journal complet pour la phase (vague 1)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 02-02-PLAN.md — Fondation du design system : `/securite` dans le gabarit, Geist auto-hébergée, jetons et contrastes testés, pages 404/500 en français, composants de formulaire (vague 2)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 02-03-PLAN.md — Compte par code e-mail : `/connexion`, code, session, `/bienvenue` (nom), déconnexion, transports d'e-mail fermés par défaut, fumée HTTP via la boîte de développement (vague 3)

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 02-04-PLAN.md — Consentement qui nomme le compte, preuve de compte HMAC, outil `whoami`, identité du spike retirée du code, aides de test et fumée sur un vrai compte (vague 4)

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 02-05-PLAN.md — Page d'installation guidée : lien de préremplissage officiel, nombre d'étapes calculé, emplacements de captures, Claude Code et organisations, `/` → `/installer` (vague 5)

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 02-06-PLAN.md — Connexion Google hors ligne en test, liste blanche `/api/auth/*`, tous les états d'erreur du code (blocage, expiration, 429, renvoi, échec d'envoi) (vague 6)

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 02-07-PLAN.md — Connexion durable (durées des jetons, miroir D1 des accès, plafond absolu, garde de révocation) et page « Claudes connectés » avec retrait d'accès (vague 7)

**Wave 8** *(blocked on Wave 7 completion)*
- [x] 02-08-PLAN.md — Clôture : fumée publique pour l'hôte déployé, configuration du spike retirée, plan 01-07 mis à jour, balayage du contrat UI, revue après construction et vérification de fin de phase (vague 8)

**Clôture de la phase 2 :** le code est terminé après 02-08, mais la phase n'est vérifiée qu'après l'exécution du plan 01-07 (déploiement et vérifications sur vrais comptes, y compris les points de la phase 2 : 24 h sur web, Desktop et mobile, `whoami`, retrait d'accès depuis un vrai Claude). Ordre : construire la phase 2 → exécuter 01-07 → vérifier la phase 2.
**UI hint**: yes
**Research flag**: ciblée : détails OAuth propres à Claude (CIMD avec DCR en repli, découverte, rotation des refresh tokens, taille de jeton, délai de 10 secondes sur `/token`), câblage `workers-oauth-provider` + Better Auth selon le résultat du spike de la phase 1.

### Phase 3: Envoi de brief entre contacts
**Goal:** En tant qu'utilisateur, je veux dire à mon Claude « envoie ce brief à Paul » et que Paul le lise sur le web, afin d'en finir avec les .md copiés-collés.
**Mode:** mvp
**Depends on**: Phase 2
**Requirements**: CONT-01, CONT-03, SEND-01, SEND-02, SEND-03, RECV-01, RECV-02, RECV-06, SEC-01, CRED-01
**Success Criteria** (what must be TRUE):
  1. Un utilisateur invite un autre utilisateur existant par un lien ; le contact n'apparaît dans les deux carnets qu'après acceptation des deux côtés.
  2. Depuis n'importe quelle surface Claude, « envoie ce brief à Paul » envoie un brief texte / Markdown structuré (objectif, contexte, décisions, contraintes, questions ouvertes) ; si deux contacts s'appellent Paul, le serveur renvoie les candidats et Claude fait choisir, sans qu'aucun outil ne liste tout le carnet.
  3. L'expéditeur reçoit un reçu (identifiant, taille, empreinte SHA-256) ; renvoyer le même message ne crée ni doublon ni seconde ligne au registre, et le compteur d'envois visible sur le web augmente d'une seule unité.
  4. Le destinataire reçoit un e-mail à l'arrivée, ouvre la page web du message, voit l'aperçu, l'accepte ou le refuse ; après acceptation, il lit et copie le texte intact (même empreinte SHA-256) sans connecteur.
  5. Le contenu est stocké chiffré (clé par message) ; une chaîne canari envoyée dans un message n'apparaît dans aucun journal ni en clair dans la base.
**Plans:** 10/10 plans executed

Plans:
**Wave 1**
- [x] 03-01-PLAN.md — Vague 0 : rapprochement des interfaces de la phase 2 et trousseau du Vault ; traceur : `send_message` → brief canonique chiffré (clé par message) → D1 → page web de décision → acceptation → lecture avec la même empreinte SHA-256 (vague 1)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 03-02-PLAN.md — Aucun contenu dans les journaux : gabarits et événements de la phase 3, garde de console chargée en premier, capture des tests après filtrage, canari sur le vrai trajet (vague 2)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 03-03-PLAN.md — Brief structuré et validé, reçu complet, renvoi sans doublon ni conflit, registre de crédits en ajout seul (vague 3)

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 03-04-PLAN.md — Résolution du destinataire côté serveur, `find_contacts` borné, deux « Paul » refusés avec candidats, surface d'outils verrouillée (vague 4)

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 03-05-PLAN.md — E-mail d'arrivée par boîte d'envoi (limitation, échec sans effet sur l'envoi, clé d'idempotence Resend) et retour à la bonne page après connexion (vague 5)

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 03-06-PLAN.md — Contacts par lien, première moitié : lien affiché une seule fois, page de l'invité, acceptation ou refus par POST ; icônes vendues après contrôle npm automatique (vague 6)

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 03-07-PLAN.md — Contacts, seconde moitié : confirmation par l'invitant, deux carnets dans un seul lot, e-mails de demande et de confirmation (vague 7)

**Wave 8** *(blocked on Wave 7 completion)*
- [x] 03-08-PLAN.md — Pages de message complètes : décision sur métadonnées, lecture dans la boîte non vérifiée, copie, téléchargement, empreintes, repères de caractères invisibles, boîte de réception et compteur d'envois (vague 8)

**Wave 9** *(blocked on Wave 8 completion)*
- [x] 03-09-PLAN.md — Rotation de la clé maîtresse sans rechiffrer le contenu (tâche horaire reprenable, générateur, procédure) et preuve canari : aucun clair nulle part (vague 9)

**Wave 10** *(blocked on Wave 9 completion)*
- [x] 03-10-PLAN.md — Clôture : promesse de confidentialité au présent pour ce qui est livré, fumée locale de bout en bout, balayage des pages et confinement du texte tiers, revue après construction et vérification de fin de phase (vague 10)

**Clôture de la phase 3 :** le code est terminé après 03-10 ; les vérifications qui demandent l'hôte déployé (envoi depuis claude.ai web, mobile et Desktop, lien d'e-mail ouvert sur téléphone, clé du Vault de production) attendent le plan 01-07, comme pour la phase 2.
**UI hint**: yes
**Research flag**: ciblée : surface d'acceptation hors modèle sur chaque appareil (page web ouverte depuis le mobile, Desktop, Claude Code), filtrage des journaux au niveau du transport, enveloppes de clés multiples du Vault (type `kms` seul au départ).

### Phase 4: Lecture dans Claude sans danger
**Goal:** En tant que destinataire, je veux dire « lis mes messages » à mon Claude, afin de reprendre un brief accepté sans que son contenu puisse piloter mon Claude.
**Mode:** mvp
**Depends on**: Phase 3
**Requirements**: RECV-03, RECV-04, RECV-05, SEC-02, SEND-05
**Success Criteria** (what must be TRUE):
  1. Le destinataire dit « lis mes messages » sur n'importe quelle surface, mobile compris : son Claude liste ses messages puis lit le contenu de ceux qu'il a acceptés sur le web.
  2. Même avec « toujours autoriser » activé, aucun outil ne peut accepter un message, et un message non accepté n'expose à Claude que des métadonnées produites par le serveur, jamais un texte écrit par l'expéditeur.
  3. Le contenu lu arrive dans une enveloppe « donnée non fiable » à délimiteur aléatoire, débarrassé des caractères invisibles, images et liens Markdown neutralisés ; un corpus d'injection rejoué contre un compte relié à Gmail et Drive ne provoque ni envoi sortant non confirmé ni chargement d'image externe.
  4. Après lecture d'un contenu tiers, toute demande d'envoi sortant reste en attente jusqu'à ce que l'humain la confirme hors du modèle, sur une page web qui montre exactement ce qui part et à qui.
  5. Au-delà des plafonds de débit et de diffusion du compte, l'envoi est refusé avec un message factuel et rien ne part.
**Plans:** 12/12 plans executed

Plans:
**Wave 1**
- [x] 04-01-PLAN.md — Vague 0 : rapprochement des interfaces de la phase 3, envoi scindé en préparation et validation avec garde d'envoi retenu, tables de lecture ; traceur : lecture acceptée → `open_message` (lecture enregistrée d'abord, enveloppe non fiable) → envoi retenu → `/confirmer/:id` → un seul message (vague 1)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 04-02-PLAN.md — Assainissement linéaire (caractères invisibles, images, liens, balises) jugé par un analyseur CommonMark de test, fuzz et banc CPU, branché sur `open_message` (vague 2)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 04-03-PLAN.md — `list_inbox` en métadonnées seules avec noms filtrés, pagination de `open_message` par `part` sous les plafonds de caractères et d'octets, réponses uniformes (vague 3)

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 04-04-PLAN.md — Journal de la phase 4 (gabarits et énumérations) et outils de spike hors production derrière `SPIKE_TOOLS`, fenêtre de mesure du plan 01-07 (vague 4)

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 04-05-PLAN.md — Surface d'outils fermée : enregistrement unique à effet déclaré, garde de sortie dans l'enveloppe, instantané de référence, preuves RECV-03 (vague 5)

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 04-06-PLAN.md — Garde de sortie complète (fenêtre glissante par utilisateur, renvoi déjà parti, doublons, expiration et purge), plafonds des demandes retenues, noms de contacts présentés comme données (vague 6)

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 04-07-PLAN.md — Page de confirmation complète (tous les états P18, étiquette « Écrit par votre Claude ») et retour après connexion (vague 7)

**Wave 8** *(blocked on Wave 7 completion)*
- [x] 04-08-PLAN.md — Plafonds d'envoi sur l'outil et sur la confirmation web (heure, jour, diffusion, destinataire, messages en attente), cadence d'appels par Claude connecté (vague 8)

**Wave 9** *(blocked on Wave 8 completion)*
- [x] 04-09-PLAN.md — Liste « Envois en attente », élément de navigation conditionnel, e-mail `send_pending` (vague 9)

**Wave 10** *(blocked on Wave 9 completion)*
- [x] 04-10-PLAN.md — Retouches des pages de la phase 3 (« Transmis à Claude », lecture dans Claude), `/securite` et `/installer` (vague 10)

**Wave 11** *(blocked on Wave 10 completion)*
- [x] 04-11-PLAN.md — Corpus d'injection bilingue et extrait InjecAgent sous MIT, banc « modèle qui obéit à tout », contrôle des textes destinés au modèle, protocole en conditions réelles (vague 11)

**Wave 12** *(blocked on Wave 11 completion)*
- [x] 04-12-PLAN.md — Clôture : fumée locale du parcours complet (lecture puis réponse confirmée), balayage des pages, confinement, journaux sans contenu, revue après construction, vérification de fin de phase (vague 12)

**Clôture de la phase 4 :** le code est terminé après 04-12 ; les vérifications qui demandent l'hôte déployé et de vrais Claude (« lis mes messages » sur web, Desktop et mobile, protocole `04-INJECTION-LIVE.md` avec Gmail et Drive) attendent le plan 01-07, comme pour les phases 2 et 3.
**UI hint**: yes
**Research flag**: ciblée : corpus d'injection en régression, règle de sortie déterministe côté serveur, limites de l'approbation par appel (« toujours autoriser », mode Research), chargement des images Markdown dans les résultats d'outil de claude.ai.

### Phase 04.1: Notifications sans e-mail (INSERTED)

**Goal:** En tant qu'utilisateur, je veux savoir qu'un brief m'attend sans dépendre de l'e-mail, afin de le lire dans la minute, que je sois dans Claude ou devant mon ordinateur.
**Requirements**: NOTIF-01, NOTIF-02
**Depends on:** Phase 4 (`list_inbox`, `registerRelayTool` et l'instantané `tools/list`, contrat des textes destinés au modèle, page `/installer`, contexte de navigation)
**Success Criteria** (what must be TRUE):
  1. La page d'installation propose une phrase à copier dans les préférences de Claude (texte exact fixé par 04.1-UI-SPEC D83 : vérifier au début de chaque conversation les nouveaux messages HopBrief non encore signalés) ; avec elle, Claude liste les messages en attente au début d'une conversation, à partir des seules métadonnées vérifiées par le serveur
  2. Toute réponse d'un outil HopBrief peut signaler, par une ligne factuelle sans consigne ni lien, le nombre de messages en attente de décision ; la ligne apparaît une fois par message devenu dû, puis se tait 24 h ou jusqu'à une nouvelle arrivée (règle anti-harcèlement du porteur)
  3. Sur ordinateur, l'utilisateur active en un clic des notifications du navigateur sur `app.hopbrief.com` ; un brief reçu déclenche une notification (expéditeur vérifié seulement, aucun contenu, aucun nom choisi) même navigateur en arrière-plan, et un clic ouvre la page de décision
  4. Les notifications se désactivent sur la même page ; un abonnement expiré ou refusé par le navigateur est supprimé ; le code navigateur est isolé des pages de lecture et la CSP de ces pages reste inchangée
  5. L'e-mail d'arrivée reste le filet de sécurité
**Plans:** 7/7 plans executed

Plans:
**Wave 1** *(blocked on phase 4 completion: every 04-*-SUMMARY.md)*
- [x] 04.1-01-PLAN.md — Vague 0 : rapprochement des interfaces de la phase 4 telle que construite, migration unique de la phase (0011 attendue : `message.reminded_at`, `reminder_pref`, `push_subscription`), journal de toute la phase ; traceur : A envoie, la réponse suivante de n'importe quel outil dans le Claude de B se termine par la ligne factuelle du nombre de messages en attente de décision, une seule fois (« Je l'ai fait ») (vague 1)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 04.1-02-PLAN.md — `list_inbox` marque ce qui a déjà été signalé et dit quand les rappels sont coupés ; outil `set_reminders` (effet `self-setting`, coupure refusée après une lecture) ; instantané `tools/list` modifié par ce seul outil (vague 2)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 04.1-03-PLAN.md — Page `/notifications`, section « Dans Claude » sans JavaScript et interrupteur web, lien depuis `/appareils`, retour après connexion ; section « Être prévenu d'un nouveau message » de `/installer` avec la phrase de préférences (vague 3)

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 04.1-04-PLAN.md — Contrôle de légitimité et épinglage de `@block65/webcrypto-web-push` 2.0.0, configuration VAPID, oracle RFC 8291 ; traceur : un brief envoyé depuis Claude produit une notification chiffrée (adresse vérifiée et identifiant seulement) ; liste blanche des services, réponses 404/410, éventail borné (vague 4)

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 04.1-05-PLAN.md — Second point d'arrivée (`/confirmer`), purge horaire, notification d'essai, routes d'abonnement liées à la session, désabonnement à la déconnexion, section « Sur cet ordinateur » sans JavaScript (vague 5)

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 04.1-06-PLAN.md — `sw.js` (portée `/assets/push/`) et `activer.js`, tests pilotés en Node, `CSP_NOTIFICATIONS` sur `/notifications` seulement, états rendus par le serveur, règle `[hidden]` (vague 6)

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 04.1-07-PLAN.md — Clôture : section `/securite`, aide VAPID et `04.1-USER-SETUP.md`, fumée locale, balayages des pages et des journaux, revue après construction, vérifications de fin de phase dont le contrôle en vrai navigateur sur la production (vague 7)

**Clôture de la phase 04.1 :** le code est terminé après 04.1-07 ; le déploiement (migrations distantes, paire VAPID posée une seule fois, mise en ligne) est fait par l'orchestrateur ; les vérifications en vrais navigateurs et sur de vrais Claude (phrase de préférences, notification en arrière-plan, clic vers la page de décision, désactivation, abonnement retiré) se font ensuite sur https://app.hopbrief.com. Les migrations des phases 5 et 6 sont numérotées après celle de cette phase.
**UI hint**: yes

### Phase 5: Suivi, rappel et blocage
**Goal:** En tant qu'utilisateur, je veux suivre mes envois, rappeler un message et écarter un contact, afin de garder la main sur ce que je partage et reçois.
**Mode:** mvp
**Depends on**: Phase 4 — les plans s'appuient sur les interfaces de la phase 4 telle que construite (`prepareSend` / `commitSend`, `open_message`, `list_inbox`, `registerRelayTool` et l'instantané `tools/list`, `runEgressMaintenance`, contexte de navigation, migrations 0007 à 0010) ; le plan 05-01 ne démarre que si les fichiers 03-01..03-10-SUMMARY.md et 04-01..04-12-SUMMARY.md existent, et sa migration est numérotée après la plus haute existante (0011 attendue).
**Requirements**: CONT-02, SEND-04, RECV-07
**Success Criteria** (what must be TRUE):
  1. L'expéditeur voit, dans son Claude et sur sa page d'envois, si chaque message est livré, accepté ou lu.
  2. L'expéditeur rappelle un message pas encore lu ; le destinataire ne peut plus l'ouvrir, ni dans Claude ni sur le web.
  3. Un message expire après le délai par défaut et n'est plus lisible nulle part ; l'expéditeur voit qu'il a expiré.
  4. L'utilisateur supprime ou bloque un contact ; ce contact ne peut plus lui envoyer de message, et un contact bloqué ne peut pas non plus lui renvoyer d'invitation.
**Plans:** 9/9 plans executed

Plans:
**Wave 1** *(blocked on phase 4 completion: every 04-*-SUMMARY.md)*
- [x] 05-01-PLAN.md — Vague 0 : rapprochement des interfaces des phases 3 et 4, migration 0011 (date de statut du contact, réclamation silencieuse, index), journal de la phase 5 ; traceur : `/envois` → détail → confirmation → rappel par POST, contenu effacé dans le même lot, le destinataire ne peut plus l'ouvrir ni sur le web ni dans Claude (vague 1)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 05-02-PLAN.md — Pages « Messages envoyés » complètes : six états, légende, états vides, texte envoyé dans la boîte « Écrit par votre Claude », empreinte, confirmation du rappel par état, icônes `undo-2` et `ban` vérifiées, entrée de navigation, retour après connexion (vague 2)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 05-03-PLAN.md — Rappel jusqu'au bout : renvoi le jour même comme nouveau message (D42, idempotence conservée), rappel et première lecture par Claude mutuellement exclusifs, aucun e-mail pour un message fermé, pages « Rappelé » / « Expiré » et lignes de transparence du destinataire (vague 3)

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 05-04-PLAN.md — Outil `list_sent` en lecture seule (états, nom filtré et étiqueté, aucun texte, aucune marque de lecture) et surface d'outils re-épinglée sans outil de rappel, suppression ou blocage (vague 4)

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 05-05-PLAN.md — Supprimer ou bloquer un contact : un seul lot `endContact` identique pour l'autre personne, pages « Gérer un contact » et confirmations, déblocage, section « Contacts bloqués » (vague 5)

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 05-06-PLAN.md — Règles silencieuses du blocage (invitations refusées sans trace, réclamations silencieuses), retour d'un contact après suppression ou déblocage (lignes `removed` réactivées, lignes `blocked` jamais), garde à l'écriture des envois, preuves d'indiscernabilité et d'ordre des contrôles (vague 6)

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 05-07-PLAN.md — Expiration partout dès `expires_at` et effacement horaire (alignement d'état, contenu et clés détruits, demandes de contact expirées, reprise des e-mails bloqués) (vague 7)

**Wave 8** *(blocked on Wave 7 completion)*
- [x] 05-08-PLAN.md — « Installer » retiré de la navigation une fois un Claude relié (lien depuis « Claudes connectés »), `/securite` : sections « Durée de conservation et rappel » et « Suivi des envois et contacts », nouvelle formulation de confidentialité (vague 8)

**Wave 9** *(blocked on Wave 8 completion)*
- [x] 05-09-PLAN.md — Clôture : fumée locale (liste, rappel, renvoi, blocage, déblocage), balayage des pages, confinement, journaux sans contenu, garde de lecture intacte, revue après construction, vérification de fin de phase (vague 9)

**Clôture de la phase 5 :** le code est terminé après 05-09 ; les vérifications qui demandent l'hôte déployé et de vrais Claude (« où en sont mes envois ? » sur web, Desktop et mobile, tâche horaire observée en production, rappel et blocage depuis un téléphone) attendent le plan 01-07, comme pour les phases 2 à 4.
**UI hint**: yes
**Research flag**: non : schémas standards (machines à états, tâche planifiée d'expiration).

### Phase 6: Invitation par lien magique
**Goal:** En tant qu'utilisateur, je veux envoyer un brief à quelqu'un qui n'a pas de compte, afin qu'il le lise et rejoigne le service en quelques clics.
**Mode:** mvp
**Depends on**: Phase 5 (and, through it, phases 3 and 4) — les plans s'appuient sur les interfaces des phases 3, 4 et 5 telles que construites (`confirmRequest` et la paire de contacts réactivable, `contact_invitation.silenced_at`, `prepareSend`, `holdSend` et `pending_send`, `/confirmer/:id`, `registerRelayTool` et l'instantané `tools/list`, les seaux de débit, `effectiveState`, `listSent` et `list_sent`, `runEgressMaintenance` et les étapes horaires de la phase 5, le Vault et sa maintenance) ; le plan 06-01 ne démarre que si les fichiers 03-01..03-10, 04-01..04-12 et 05-01..05-09-SUMMARY.md existent, et ses migrations sont numérotées après la plus haute existante (0012 et 0013 attendues).
**Requirements**: INV-01, INV-02, INV-03, INV-04
**Success Criteria** (what must be TRUE):
  1. Envoyer à une adresse sans compte crée une invitation avec message retenu et rend à l'expéditeur un lien qu'il transmet lui-même (WhatsApp, e-mail) ; la plateforme n'écrit pas à l'invité.
  2. Sur la page du lien, l'invité ne voit que des métadonnées vérifiées tant qu'il n'a pas prouvé qu'il contrôle l'adresse invitée ; l'ouverture du lien par un scanner de messagerie ne consomme pas l'invitation.
  3. Après cette preuve, l'invité accepte : son compte et le contact mutuel sont créés, puis il est guidé jusqu'à l'installation du connecteur et lit le brief dans son Claude.
  4. Un invité qui ne peut pas installer le connecteur (emplacement Free déjà pris, membre non Owner d'une organisation) lit et copie le brief sur le web sans rien installer.
  5. Au-delà du plafond quotidien d'invitations, l'expéditeur ne peut plus en créer ce jour-là et en est informé par un message factuel.
**Plans:** 12/12 plans executed

Plans:
**Wave 1** *(blocked on phase 5 completion: every 03-*, 04-* and 05-*-SUMMARY.md)*
- [x] 06-01-PLAN.md — Vague 0, partie 1 : rapprochement des interfaces des phases 3, 4 et 5 (tableau dans 06-01-SUMMARY.md), migration 0012 (invitations, refus définitifs, signalements), drapeau `INVITATIONS_ENABLED` fermé en production avec contrôle des mentions légales et liaisons de configuration (vague 1)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 06-02-PLAN.md — Vague 0, partie 2 : dérivation du lien et du code, empreinte de l'adresse et indice, identifiant du message, liens WhatsApp et e-mail, journal de la phase 6 et liste `next` (vague 2)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 06-03-PLAN.md — Traceur : brief envoyé par Claude à une adresse → invitation scellée → page du lien → preuve par code → acceptation → confirmation par l'expéditeur → lecture web avec la même empreinte ; page du lien en lecture seule pour les scanners, titre générique (vague 3)

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 06-04-PLAN.md — Page du lien complète (cinq faits seulement), demande de code uniforme et limitée par IP, page de code en variante invitation, page neutre, propre invitation, page « pas encore ouvertes » (503) (vague 4)

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 06-05-PLAN.md — Décision après preuve, acceptation liée à la boîte prouvée (course, rejeu, expiration), blocages dans les deux sens, code de secours `/invitation` (vague 5)

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 06-06-PLAN.md — Refus et signalement sans compte, page d'issue, refus définitif seulement après preuve, composant `ChoiceField`, section `/securite#invitations` (vague 6)

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 06-07-PLAN.md — `send_message` : paramètre `to_email` sous le drapeau, tous les résultats dans l'ordre D75, plafonds atomiques dans l'INSERT, invitations inertes, limite de service, deux instantanés `tools/list` (vague 7)

**Wave 8** *(blocked on Wave 7 completion)*
- [x] 06-08-PLAN.md — Page de partage de l'expéditeur (tous les états), retrait confirmé, section « Invitations avec un message » et compteur quotidien sur `/contacts` (vague 8)

**Wave 9** *(blocked on Wave 8 completion)*
- [x] 06-09-PLAN.md — Garde de sortie d'abord : envoi retenu vers une adresse (reconstruction de `pending_send`), variante invitation de `/confirmer/:id`, lignes de `/envois-en-attente` (vague 9)

**Wave 10** *(blocked on Wave 9 completion)*
- [x] 06-10-PLAN.md — Confirmation par l'expéditeur complète (adresse vérifiée, refus qui efface), variantes des e-mails de demande et de confirmation, guide `/premiers-pas` de l'invité (vague 10)

**Wave 11** *(blocked on Wave 10 completion)*
- [x] 06-11-PLAN.md — Invitations dans `/envois` et `list_sent`, expiration à la lecture partout, tâche horaire (effacement, purge, signalements) et ré-emballage des briefs retenus (vague 11)

**Wave 12** *(blocked on Wave 11 completion)*
- [x] 06-12-PLAN.md — Clôture : fumée locale du parcours à deux côtés, balayage des pages, confinement, gardes, journaux sans contenu, revue après construction, vérification de fin de phase (vague 12)

**Clôture de la phase 6 :** le code est terminé après 06-12 ; les invitations restent fermées en production (`INVITATIONS_ENABLED=false`) jusqu'à la relecture juridique de la notice ; les vérifications qui demandent l'hôte déployé et de vrais appareils (lien ouvert dans WhatsApp, code lu sur le même téléphone, aperçus de lien, emplacement Free pris) attendent le plan 01-07, comme pour les phases 2 à 5.
**UI hint**: yes
**Research flag**: légère : anti-abus des invitations, base légale RGPD de l'adresse invitée, liens consommés par les scanners de messagerie.

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4 → 5 → 6

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Spike de plateforme et choix fondateurs | 7/7 | In Progress | - |
| 2. Compte et connecteur | 8/8 | In Progress | - |
| 3. Envoi de brief entre contacts | 10/10 | In Progress | - |
| 4. Lecture dans Claude sans danger | 12/12 | In Progress | - |
| 5. Suivi, rappel et blocage | 9/9 | In Progress | - |
| 6. Invitation par lien magique | 12/12 | In Progress | - |

### Phase 7: Identité visuelle et page d'accueil

**Goal:** En tant que porteur, je veux une identité visuelle HopBrief soignée, inspirée de Linear (sombre d'abord, typographie forte, produit montré en situation, illustrations au trait), sur l'application et sur une page d'accueil `hopbrief.com`, afin que le produit inspire confiance dès le premier regard, sans affaiblir la sécurité.
**Requirements**: BRAND-01, BRAND-02
**Depends on:** Phase 6 (toutes les pages de l'application existent) ; références `.planning/design-refs/` et décision du porteur du 2026-12-01
**Success Criteria** (what must be TRUE):
  1. Un logo et une signature visuelle HopBrief (couleur teal conservée, aucune reprise d'asset, de texte ou de mise en page de Linear) sont appliqués à toutes les pages de l'application, en thème sombre par défaut et clair, contrastes AA tenus
  2. La page d'accueil `hopbrief.com` (et `www`) présente le produit (promesse, démonstration en situation d'un brief envoyé puis reçu, trois piliers illustrés au trait, appel à l'action vers `app.hopbrief.com`), sans script tiers ni police ou image distante, avec la mention « fonctionne avec Claude, non affilié à Anthropic »
  3. Les contraintes de sécurité restent intactes : CSP stricte, aucun script sur les pages de lecture, contenu tiers confiné dans les encadrés « non vérifié »
  4. Une revue Critique de chaque page clé atteint au moins 7 sur chaque dimension
**Plans:** 10/10 plans executed

Plans:
**Wave 1** *(blocked on phases 5 and 6 completion: every 05-* and 06-*-SUMMARY.md)*
- [x] 07-01-PLAN.md — Vague 0 : rapprochement des pages, composants, classes et tests des phases 2 à 6 telles que construites (tableau dans 07-01-SUMMARY.md), définition unique du jeu de classes CSS, configuration du site (`SITE_BASE_URL`, `SITE_HOSTS`, `LEGAL_*` vides) et contrôle de déploiement, sans changer les routes (vague 1)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 07-02-PLAN.md — Traceur : hopbrief.com affiche l'en-tête HopBrief en thème sombre, le choix « Clair » tient sans JavaScript, www redirige, l'apex n'atteint jamais le code de l'app, d'OAuth ou du MCP ; chemins de l'apex fermés, robots et 404 (vague 2)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 07-03-PLAN.md — Jetons révisés (sombre par défaut, clair, « Comme l'appareil »), contrastes AA dans les deux thèmes, thème du cookie sur toutes les pages de l'app, formulaire « Apparence » dans le pied de page, `POST /apparence` sur l'hôte de l'app (vague 3)

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 07-04-PLAN.md — Logo « hop-h » et marque, navigation discrète avec pastille « Se connecter », rangée de liens du pied de page (« Mentions légales » dès que publiables), favicon (vague 4)

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 07-05-PLAN.md — Restylage de tous les composants (pastilles, cartes 12 px, survols relevés) et les quatre invariants de l'encadré « contenu non vérifié » en tests (vague 5)

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 07-06-PLAN.md — Illustrations isométriques au trait régénérées par un test, glyphe du bac vide sur chaque état vide (vague 6)

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 07-07-PLAN.md — Page d'accueil : en-tête, grand titre, appel à l'action, produit en situation (Léa → Paul) avec son unique animation d'arrivée (vague 7)

**Wave 8** *(blocked on Wave 7 completion)*
- [x] 07-08-PLAN.md — Page d'accueil : trois piliers illustrés, « Comment ça marche », sécurité, questions fréquentes selon les drapeaux, clôture, pied de page, règles d'honnêteté du texte (vague 8)

**Wave 9** *(blocked on Wave 8 completion)*
- [x] 07-09-PLAN.md — Mentions légales avec emplacements à compléter, référencement des deux pages publiques, contrôle HTTP de l'apex en aperçu local, étapes de déploiement (07-USER-SETUP.md) (vague 9)

**Wave 10** *(blocked on Wave 9 completion)*
- [x] 07-10-PLAN.md — Clôture : balayage du contrat des pages de l'apex, fumée sur les deux hôtes, captures sombre et clair de 320 à 1440 px, revues Hallmark, accessibilité et Critique ≥ 7, approbation visuelle du porteur (vague 10)

**Clôture de la phase 7 :** le code est terminé après 07-10 ; aucune route de production n'est modifiée par un plan. La mise en ligne de hopbrief.com et www est une étape de déploiement de l'orchestrateur (07-USER-SETUP.md), possible seulement quand le porteur a fourni les quatre valeurs des mentions légales ; l'app restylée peut être déployée avant, le lien « Mentions légales » restant masqué tant que ces valeurs sont vides.
**UI hint**: yes
**Research flag**: non : contrat de conception approuvé (07-UI-SPEC.md), aucune dépendance nouvelle.
