# HopBrief

## What This Is

HopBrief (anciennement « Relay », nom provisoire) est un service qui permet à une personne de dire à son Claude « envoie ce brief à Paul », et au Claude de Paul de le recevoir directement, sans passer par un .md copié-collé, un mail ou un Drive. Chaque utilisateur ajoute des contacts validés des deux côtés et leur envoie des briefs structurés ; le destinataire accepte hors de Claude, puis dit à son Claude « Lis mes messages HopBrief. ». Le service est un connecteur MCP distant unique (https://app.hopbrief.com/mcp) accompagné d'une application web (https://app.hopbrief.com) et d'une page d'accueil (https://hopbrief.com). Cible initiale : les founders SaaS / e-commerce non techniques (pas de GitHub, pas de terminal), puis les équipes et le grand public.

Inspiration : tweet du 21/11/2026 (@andrealbriziom) — « le jour où on pourra dire à notre claude de parler au claude d'une autre personne pour le briefer... juste t'ajoutes des claudes en contact et tu send les dossiers dans le bon projet de ton gars ».

## Core Value

Un brief envoyé par le Claude de A arrive, intact et lisible, dans le Claude de B en moins d'une minute et sans aucune manipulation technique — sans jamais devenir un vecteur d'attaque contre le Claude de B.

*Revue du 2026-12-02 (clôture du jalon 1) : toujours la bonne priorité. Le jalon 1 a montré que la promesse tient grâce à la porte d'acceptation hors modèle, à l'enveloppe non fiable et à la garde de sortie ; ces invariants deviennent des contraintes de toutes les phases du jalon 2.*

## Business Context

- **Customer**: founders SaaS / e-commerce non techniques, puis équipes (espace entreprise) et grand public
- **Revenue model**: freemium à crédits (registre en ajout seul posé au jalon 1, sans blocage) ; facturation par siège pour l'espace équipe ; croissance virale par invitation (chaque envoi à un non-utilisateur = acquisition). Aucune promotion ni lien de paiement dans les résultats d'outil (politique d'annuaire) : la limite atteinte est une erreur factuelle avec un lien vers la page de compte
- **Success metric v1**: le créateur et 2-3 contacts l'utilisent réellement chaque semaine à la place des .md copiés-collés (à mesurer par le porteur maintenant que le service est en ligne)
- **Strategy notes**: produit public à terme (Chrome Web Store, annuaire Anthropic, paiement) ; différenciation par le carnet de contacts inter-organisations, la sécurité vendue comme argument, la simplicité pour non-techniques, plus tard le multi-IA

## Current Milestone: v2.0 Jalon 2

**Goal:** Faire de HopBrief un échange à double sens utilisable au quotidien par des personnes et des équipes (réponse en retour, skills, briefs plus confortables, autres IA, espace équipe, fichiers, extension Chrome), puis le monétiser et le lancer publiquement, sans jamais affaiblir les invariants de sécurité du jalon 1.

**Target features:**
- Réponse en retour dans le même fil (REPLY-01) et boutons Copier (COPY-01)
- Partage de skills d'un seul fichier, après aperçu explicite (SKILL-01)
- Confort des briefs : versions, listes d'envoi, suivi des actions, lecture unique, modèles (BRIEF-01..05)
- Autres IA (ChatGPT, Le Chat, Copilot, Gemini), recherche d'abord (MULTI-01..02)
- Espace équipe : membres, guide d'installation pour l'organisation, admin sans accès au contenu, puis règles, SSO, domaine (TEAM-01..05)
- Fichiers par lien de dépôt et lecture paginée (FILE-01..02)
- Extension Chrome sur claude.ai (EXT-01..05)
- Notifications entreprise Slack / Teams / webhook et PWA iPhone (NOTIF-B2B-01..03, NOTIF-03)
- Monétisation par crédits et Stripe (PAY-01..04), inbox scellée (SEAL-01), lancement public (PUB-01..03)

**Ordre validé par le porteur (2026-12-01, complété 2026-12-02) :** phases 8 à 18, voir ROADMAP.md.

## Requirements

### Validated

Livré et déployé au jalon 1 (v1.0, 2026-12-02). Vérification de fin de phase « human_needed » : les contrôles sur vrais appareils et vrais comptes restent au porteur (WINDOWS.md).

- ✓ PLAT-02 Nom commercial HopBrief, domaine hopbrief.com, URL définitive du connecteur https://app.hopbrief.com/mcp — v1.0
- ✓ PLAT-03 Formulation unique de confidentialité publiée sur /securite, sans « bout en bout » — v1.0
- ✓ PLAT-04 Base D1 en juridiction UE, journaux non persistés — v1.0
- ✓ AUTH-01..05 Compte sans mot de passe (code e-mail, Google), installation guidée, consentement nominatif, connexion durable (1 h / 90 j glissants / 365 j max), liste et révocation des Claude connectés — v1.0
- ✓ CONT-01..03 Contacts par lien confirmés des deux côtés, suppression et blocage indiscernables, résolution côté serveur sans liste du carnet — v1.0
- ✓ SEND-01..05 Envoi de brief structuré depuis Claude, reçu SHA-256 idempotent, statuts et rappel, plafonds d'envoi — v1.0
- ✓ RECV-01..07 E-mail d'arrivée, décision sur métadonnées hors modèle, lecture dans Claude enveloppée et assainie, lecture web de repli, expiration à 30 jours — v1.0
- ✓ SEC-01..02 Contenu chiffré au repos (Vault, clé par message, rotation), confirmation humaine de toute sortie après lecture (taint 2 h) — v1.0
- ✓ INV-01..04 Invitation par lien magique avec preuve d'adresse et plafonds (déployée fermée : `INVITATIONS_ENABLED=false` jusqu'à la relecture juridique) — v1.0
- ✓ NOTIF-01..02 Rappel factuel dans Claude (coupable) et notifications navigateur Web Push sans contenu — v1.0
- ✓ BRAND-01..02 Identité visuelle HopBrief (sombre par défaut, teal, inspirée de Linear) et page d'accueil hopbrief.com — v1.0
- ✓ CRED-01 Registre de crédits en ajout seul et compteur visible — v1.0

### Known gaps carried forward (owner-pending)

- PLAT-01 Mesures sur vrais comptes (Free neuf et payant, mobile, Desktop, Claude Code ; 24 h ; étapes d'installation ; `claude.ai/new?q=` ; rendu des images) — connecteur livré et déployé, mesures à faire par le porteur (SPIKE-LOG.md). Puis `SPIKE_TOOLS` à off et redéploiement.
- Contrôles « OWNER CHECK PENDING » de WINDOWS.md (appareils réels, lecteurs d'écran, contraste forcé, approbation visuelle de l'identité, push réel Chrome/Firefox/Safari, phrase de préférences sur chaque surface Claude).
- Relecture juridique et valeurs `LEGAL_*` (mentions légales, ouverture des invitations).
- Réponse écrite d'Anthropic sur les clauses 1.G, 2.F et 4.C de la politique d'annuaire.

### Active

Jalon 2 (v2.0, périmètre validé par le porteur le 2026-12-01), détaillé avec identifiants et traçabilité dans REQUIREMENTS.md : réponse en retour (REPLY-01), boutons Copier (COPY-01), partage de skills (SKILL-01), confort des briefs (BRIEF-01..05), autres IA (MULTI-01..02), espace équipe (TEAM-01..05), fichiers (FILE-01..02), extension Chrome (EXT-01..05), notifications entreprise (NOTIF-B2B-01..03, NOTIF-03), monétisation (PAY-01..04), inbox scellée (SEAL-01), lancement public (PUB-01..03).

### Out of Scope

- Utiliser l'API interne non documentée de claude.ai (écriture directe dans les Projets, automatisation du site) — fragile et risque CGU Anthropic ; on passe par le connecteur MCP officiel
- Conversation live autonome Claude↔Claude sans humain dans la boucle — risque d'injection en chaîne ; la réponse en retour du jalon 2 (REPLY-01) garde un humain à chaque étape (acceptation, confirmation de sortie)
- App mobile native / extension Safari iOS — le mobile est couvert par le connecteur (et par la PWA de notification NOTIF-03)
- Mention « chiffré de bout en bout » sur le canal connecteur — le serveur déchiffre à la lecture (inchangé ; l'inbox scellée SEAL-01 réduit cette fenêtre sans la supprimer)
- Ingestion automatique d'un message reçu, outil `export_conversation`, annuaire public d'utilisateurs — inchangés depuis le jalon 1
- ~~Autres IA (ChatGPT, Gemini…)~~ — retiré du hors-périmètre : validé par le porteur le 2026-12-01 pour le jalon 2 (MULTI-01..02, recherche d'abord)

## Context

- **État au 2026-12-02 :** jalon 1 livré et en production. Un seul Worker Cloudflare (OAuth 2.1 avec CIMD et DCR, MCP sans état deux époques, pages serveur Hono JSX sans JavaScript sauf `/notifications`), D1 en juridiction UE (migrations 0001 à 0014), KV pour les autorisations OAuth, Vault applicatif (AES-256-GCM, clé par message, trousseau tournant sans copie de secours), Resend pour les e-mails, Web Push VAPID. R2 activé sur le compte du porteur mais pas encore utilisé (jalon fichiers).
- **Taille :** environ 28 000 lignes TypeScript dans `apps/server/src` et `packages`, 113 000 avec les tests ; 557 commits ; 8 phases, 75 plans, 151 tâches en six jours (2026-11-27 → 2026-12-02).
- **Surface d'outils en production :** `whoami`, `find_contacts`, `send_message`, `list_inbox`, `open_message`, `list_sent`, `set_reminders` (+ `ping`), épinglée par un fichier de référence ; aucun outil n'accepte, ne rappelle, ne supprime ni ne bloque.
- **Écosystème :** un seul connecteur custom sur le plan Free de claude.ai ; les connecteurs claude.ai suivent sur web, Desktop et mobile ; Claude Code consomme le même serveur. L'extension MCP Skills (SEP-2640) et les transferts de fichiers sont en bêta, les fichiers réservés à l'annuaire.
- **Risques :** prompt injection (vecteur principal, et pire pour les skills que pour les briefs), fonction native de partage par Anthropic, politique d'annuaire (clauses 1.G, 2.F, 4.C), obligations LCEN tant que la dérogation `SITE_LEGAL_WAIVER` est active.
- **Dette et écarts connus :** 49 entrées ouvertes dans WINDOWS.md (surtout des contrôles du porteur et des retouches visuelles de détail) ; `SPIKE_TOOLS` encore actif en production jusqu'aux mesures PLAT-01.
- **Utilisateur porteur du projet :** francophone, non technique, TDAH — cycles courts, livrables visibles rapidement ; consigne permanente « finis tout » : les options recommandées sont les décisions.

## Constraints

- **Plateforme**: canal officiel uniquement (MCP distant + extension Chrome non intrusive) — CGU Anthropic et robustesse aux mises à jour de claude.ai
- **Sécurité (invariants du jalon 1, obligatoires pour toute phase du jalon 2)**: contacts validés des deux côtés ; décision d'acceptation hors modèle, sur métadonnées vérifiées ; contenu tiers toujours livré dans l'enveloppe non fiable (délimiteur aléatoire, assainissement) ; taint de lecture et garde de sortie (tout envoi après lecture confirmé par un humain sur le web) ; aucun contenu, jeton ou URL signée dans les journaux ; zéro action automatique à la réception
- **Confidentialité**: chiffrement au repos par message ; le serveur déchiffre à la lecture par le connecteur (dit honnêtement) ; l'administrateur d'un espace équipe ne voit jamais le contenu des briefs
- **UX**: utilisable par un non-technique sans terminal ni GitHub ; installation en quelques clics ; pages sans JavaScript sauf exception de même origine décidée page par page
- **Nom**: éviter « Claude » dans le nom commercial (marque Anthropic) ; « Fonctionne avec Claude. Non affilié à Anthropic. »
- **Hébergement**: données en UE ; journaux non persistés par le service ; URL du connecteur définitive (un seul emplacement custom sur Free)

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Cœur = serveur MCP distant, surcouche = extension Chrome | Couvre web, desktop, mobile et Claude Code ; canal officiel ; l'extension apporte le confort novice | ✓ Good — jalon 1 livré sans extension sur toutes les surfaces ; extension au jalon 2 |
| Lien magique pour destinataires sans compte | Moteur viral du freemium ; zéro friction à la première réception | ✓ Good (livré) — ⚠️ fermé en production jusqu'à la relecture juridique |
| Freemium à crédits, upsell via message MCP | Monétisation alignée sur l'usage | ⚠️ Revisit — pas de promotion ni de lien de paiement dans les outils (clause 4.C) : erreur factuelle + lien vers la page de compte (PAY-02) |
| Chiffrement de bout en bout visé | Briefs de founders = données sensibles | ⚠️ Revisit — tranché : chiffrement au repos par message, déchiffrement serveur à la lecture dit honnêtement ; inbox scellée (SEAL-01) au jalon 2 |
| Pas d'API interne claude.ai | Fragilité + CGU | ✓ Good — tenu sur tout le jalon 1 ; préremplissage `claude.ai/new?q=` + copie en secours |
| Scénarios traités de façon générique | Pas de scénario prioritaire exprimé | ✓ Good |
| Stack Cloudflare Workers + D1 UE + `workers-oauth-provider` + Better Auth + SDK MCP v2 sans état | Un seul déploiement, CIMD et DCR, deux époques du protocole | ✓ Good — conformité Claude prouvée par 19 tests, en production |
| Nom HopBrief, domaine hopbrief.com, connecteur https://app.hopbrief.com/mcp (2026-12-01) | Nom sans « Claude » ; URL figée avant le premier utilisateur externe | ✓ Good |
| Journaux non persistés, aucun contenu dans les journaux (garde de console, canari) | Confidentialité, RGPD | ✓ Good |
| Taint de lecture 2 h glissantes + garde de sortie confirmée sur le web | Une injection lue ne peut pas faire sortir de données sans humain | ✓ Good — corpus de 99 injections rejoué sans fuite |
| Trousseau du Vault sans copie de secours (messages expirés à 30 j) | Perte = seulement les messages en vol illisibles | — Pending (accepté par le porteur) |
| Invitations fermées en production (`INVITATIONS_ENABLED=false`) jusqu'à la relecture juridique | Base légale RGPD de l'adresse invitée | — Pending (relecture juridique) |
| Phrase magique unique « Lis mes messages HopBrief. » (2026-12-02) | Une seule phrase fixe partout (accueil, /messages, guide, bouton « Ouvrir dans Claude », push) ; jamais le nom de l'expéditeur ni le contenu dans la zone de saisie | ✓ Good |
| Apex hopbrief.com et www publiés sous `SITE_LEGAL_WAIVER` (2026-12-02) | Demande du porteur ; lien « Mentions légales » masqué tant que les quatre `LEGAL_*` sont vides ; risque LCEN signalé et accepté | ⚠️ Revisit — retirer la dérogation dès que les valeurs sont fournies |
| L'administrateur d'un espace équipe ne voit jamais le contenu des briefs (2026-12-01) | Confiance des salariés ; l'espace équipe gère membres, règles et facturation, pas la lecture | — Pending (jalon 2, TEAM-05) |
| Ordre du jalon 2 validé par le porteur (2026-12-01) : réponse en retour, skills, confort des briefs, autres IA, espace équipe, puis fichiers, extension, B2B, paiement, inbox scellée, lancement | Valeur d'usage d'abord, monétisation et lancement à la fin | — Pending (jalon 2) |
| Boutons Copier par un script minimal de même origine (COPY-01) | Friction signalée à la revue de la phase 7 (WINDOWS #46, #54) ; CSP élargie page par page seulement | — Pending (phase 8) |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-12-02 after v1.0 milestone and v2.0 milestone start*
