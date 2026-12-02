# Project Retrospective

*A living document updated after each milestone. Lessons feed forward into future planning.*

## Milestone: v1.0 — Jalon 1

**Shipped:** 2026-12-02
**Phases:** 8 (1, 2, 3, 4, 04.1, 5, 6, 7) | **Plans:** 75 | **Sessions:** non comptées (exécution continue sur six jours)

### What Was Built
- Un Worker Cloudflare unique : serveur d'autorisation OAuth 2.1 (CIMD + DCR, PKCE) et serveur MCP sans état servant les deux époques du protocole, en production sur https://app.hopbrief.com/mcp.
- Compte sans mot de passe, installation guidée, consentement nominatif, connexion durable et révocable.
- Envoi de brief structuré depuis Claude, chiffré au repos par message, reçu SHA-256 idempotent, e-mail d'arrivée, décision et lecture sur le web.
- Lecture dans Claude sans danger : décision hors modèle, enveloppe non fiable assainie, taint de lecture et garde de sortie, plafonds atomiques.
- Suivi, rappel, expiration, suppression et blocage ; rappels dans Claude et Web Push sans contenu ; invitation par lien magique (fermée en production).
- Identité visuelle HopBrief et page d'accueil hopbrief.com.

### What Worked
- Tranches verticales avec un plan « traceur » en vague 1 de chaque phase : chaque phase prouvait le parcours complet avant d'élargir.
- Invariants de sécurité écrits comme tests (surface d'outils épinglée, canari dans les journaux, corpus d'injection rejoué par un modèle qui obéit à tout) : aucune régression de sécurité d'une phase à l'autre.
- Une seule source pour chaque règle (plafonds dans `limits.ts`, phrase magique dans `claude-link.ts`, enregistrement unique des outils) : les phases suivantes réutilisent au lieu de recopier.
- Consigne permanente du porteur (« finis tout », options recommandées = décisions) : aucune attente sur des questions, décisions consignées au fil de l'eau.
- Revues indépendantes dans un contexte séparé pour la phase visuelle : elles ont trouvé des défauts que l'exécuteur ne voyait pas.

### What Was Inefficient
- Les contrôles sur vrais comptes et vrais appareils (PLAT-01 et les « OWNER CHECK PENDING ») n'ont pas pu être faits dans la session : aucune phase n'a de vérification « passed », la clôture est une clôture avec dérogation.
- Numérotation des migrations décidée dans les plans avant l'insertion de la phase 04.1 : décalages à corriger à l'exécution (0011 à 0014).
- Le registre WINDOWS.md a grossi (49 entrées ouvertes), surtout de contrôles porteur et de micro-décisions visuelles verrouillées par des UI-SPEC antérieures.
- Pages sans JavaScript : excellentes pour la CSP, mais certaines frictions (boutons Copier) ont dû être reportées faute de décision de CSP.

### Patterns Established
- Toute nouvelle forme de contenu tiers (réponse, skill, fichier, autre IA) passe par la même chaîne : métadonnées vérifiées avant acceptation humaine, enveloppe non fiable après, taint et garde de sortie.
- Plan de clôture de phase systématique : fumée locale sur HTTP réel, balayage du contrat des pages, journaux sans contenu, revue après construction.
- Drapeaux fermés par défaut en production (`SPIKE_TOOLS`, `INVITATIONS_ENABLED`, `SITE_LEGAL_WAIVER`) avec un script de contrôle de configuration.
- Toute nouvelle exception de CSP est décidée page par page (précédent D81 pour `/notifications`).

### Key Lessons
1. Les vérifications qui demandent un humain sur un vrai appareil doivent être planifiées comme un livrable du porteur avec une date, pas seulement listées.
2. Réserver les numéros de migration au moment de l'insertion d'une phase décimale.
3. Une contrainte de conception verrouillée (UI-SPEC) doit nommer qui peut la rouvrir, sinon les revues produisent des écarts « à décider par le porteur » qui s'accumulent.
4. La sécurité vendue comme argument tient parce qu'elle est testée de façon déterministe côté serveur, pas parce que le modèle obéit à des consignes.

### Cost Observations
- Model mix : non mesuré (profil « adaptive »).
- Sessions : non comptées.
- Notable : 75 plans et environ 2 600 tests en six jours ; la durée moyenne par plan est d'environ 17 minutes, les plans de clôture et de déploiement étant les plus longs (45 à 120 minutes).

---

## Cross-Milestone Trends

### Process Evolution

| Milestone | Sessions | Phases | Key Change |
|-----------|----------|--------|------------|
| v1.0 | n/d | 8 | Traceur en vague 1, invariants de sécurité en tests, consigne « finis tout » du porteur |

### Cumulative Quality

| Milestone | Tests | Coverage | Zero-Dep Additions |
|-----------|-------|----------|-------------------|
| v1.0 | ~2 600 (115 fichiers de test) | n/d | sanitiseur sans dépendance, Vault sur WebCrypto natif |

### Top Lessons (Verified Across Milestones)

1. (à confirmer au jalon 2) Les invariants de sécurité testés côté serveur tiennent quand de nouvelles fonctions s'ajoutent.
