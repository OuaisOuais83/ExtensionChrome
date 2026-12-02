# Runbook du trousseau du Vault (VAULT_KEYRING)

Document du propriétaire. Court à dessein : à relire avant le premier déploiement, puis à chaque rotation.

## Ce que protège VAULT_KEYRING, et sa limite

Chaque brief est chiffré avec une clé qui lui est propre. Cette clé est elle-même emballée par la clé maîtresse du trousseau, stockée comme secret du Worker. Le contenu chiffré est dans D1, jamais en clair.

La limite à connaître, et à ne jamais contredire dans un texte public : le serveur détient la clé maîtresse, donc il peut déchiffrer. C'est un chiffrement au repos avec une clé par message, pas un chiffrement de bout en bout. Quelqu'un qui obtiendrait à la fois la base et le trousseau pourrait lire les messages. La page publique de confidentialité (plan 03-10) le dit dans les mêmes termes.

Le trousseau est un petit JSON : `{"current": "<identifiant>", "keys": {"<identifiant>": "<clé>", ...}}`. La clé `current` emballe les nouveaux messages ; les autres clés servent à relire les messages plus anciens tant qu'ils n'ont pas été ré-emballés.

## Règles qui valent pour toutes les opérations

- Le générateur affiche sur la sortie standard, jamais dans un fichier. Ne redirigez pas sa sortie vers un fichier du dépôt, ni vers un fichier tout court.
- Une copie de chaque version du trousseau va dans votre gestionnaire de mots de passe (une note sécurisée), avant de le poser dans Cloudflare.
- Le trousseau ne figure ni dans un message, ni dans un ticket, ni dans une capture d'écran.

## 1. Premier déploiement

1. Générer le trousseau : `node apps/server/scripts/gen-keyring.ts`. Copiez la ligne affichée dans une note de votre gestionnaire de mots de passe.
2. Poser le secret : `wrangler secret put VAULT_KEYRING`, puis collez la ligne copiée à l'invite. Ne générez pas un second trousseau pour cette étape : un trousseau généré sans copie est un trousseau perdu.
3. Appliquer les migrations 0004 à 0006 sur la base distante : `wrangler d1 migrations apply relay-db --remote`. Vérifier que la base accepte les déclencheurs de la migration 0006 (registre de crédits). Si elle les refuse, retirer le fichier 0006 : la règle de code qui interdit toute modification du registre reste la protection de base.
4. Déployer (plan 01-07). Le déclencheur horaire de maintenance (`17 * * * *`) est créé par le déploiement.
5. Vérifier : envoyer un message de test entre deux comptes, l'ouvrir, puis contrôler la ligne `vault_rewrap` dans `wrangler tail` à la minute 17 : `rewrapped` à 0, `remaining` à 0, `orphaned` à 0.

## 2. Rotation planifiée (par exemple chaque année)

1. Ajouter une clé et la rendre courante, à partir de la copie sauvegardée : collez le trousseau sauvegardé dans la commande `node apps/server/scripts/gen-keyring.ts --rotate` (entrée standard). Le résultat remplace l'ancien.
2. Sauvegarder le nouveau trousseau dans le gestionnaire de mots de passe (en gardant la version précédente jusqu'à la fin de l'étape 5).
3. Poser le secret : `wrangler secret put VAULT_KEYRING`, puis déployer. Les nouveaux messages sont emballés avec la nouvelle clé ; les anciens restent lisibles grâce à l'ancienne clé, toujours présente.
4. Attendre le déclencheur horaire. Chaque exécution ré-emballe jusqu'à 200 messages, sans toucher au contenu chiffré. Suivre l'avancement avec :

   `wrangler d1 execute relay-db --remote --command "SELECT key_ref, count(*) FROM message_key WHERE kind = 'kms' GROUP BY key_ref"`

   Il ne doit plus rester qu'un seul identifiant, le nouveau. La ligne de journal `vault_rewrap` donne les mêmes chiffres : `remaining` doit être à 0.

   Depuis la phase 6, un brief retenu dans une invitation garde sa clé emballée sur la ligne de l'invitation, pas dans `message_key`, jusqu'à la confirmation du contact par l'expéditeur. La même exécution horaire les ré-emballe aussi (jusqu'à 200 par exécution) et les compte dans `rewrapped`, `orphaned` et `remaining`. La requête qui les compte :

   `wrangler d1 execute relay-db --remote --command "SELECT wrap_ref, count(*) FROM brief_invitation WHERE wrap IS NOT NULL GROUP BY wrap_ref"`

   Une invitation close ou expirée n'a plus d'emballage (la ligne est vide) : elle ne figure pas dans ce décompte. Les envois en attente de confirmation (phase 4) gardent aussi un emballage, mais au plus une heure et demie : la requête `SELECT wrap_ref, count(*) FROM pending_send WHERE wrap IS NOT NULL GROUP BY wrap_ref` doit être vide avant de retirer une clé, sans attendre de ré-emballage.
5. Seulement alors, retirer l'ancienne clé : `node apps/server/scripts/gen-keyring.ts --remove <ancien-identifiant>` (trousseau sur l'entrée standard). Sauvegarder le résultat, poser le secret (`wrangler secret put VAULT_KEYRING`), déployer.

## Règle d'or : ne jamais retirer une clé tant qu'elle emballe encore un message

Tant que l'une des requêtes de l'étape 4 (messages, invitations retenues, envois en attente) montre un nombre supérieur à zéro pour une clé, ne la retirez pas. Les messages et les briefs retenus dans une invitation concernés deviendraient illisibles : à la lecture, ils échouent en fermé (`vault_no_usable_wrap`) et le destinataire voit une page « message indisponible ». La ligne `vault_rewrap` le signale : `orphaned` est supérieur à zéro. Remède : remettre la clé retirée dans le trousseau depuis la copie sauvegardée, poser le secret, déployer ; la maintenance horaire reprend là où elle s'était arrêtée.

## 3. Compromission soupçonnée

1. Faire immédiatement la rotation de la section 2 (étapes 1 à 3) : les nouveaux messages sont tout de suite protégés par une clé que la personne qui a pu voir l'ancienne ne connaît pas.
2. Laisser la maintenance horaire ré-emballer ; dès que la requête ne montre plus que le nouvel identifiant, retirer l'ancienne clé (étape 5).
3. Garder à l'esprit : une sauvegarde de la base prise avant la rotation, associée à l'ancienne clé, reste lisible. La rotation protège l'avenir, elle ne rattrape pas une copie déjà sortie.

## 4. Perte du trousseau

Si toutes les copies du trousseau sont perdues, chaque message stocké devient illisible. Il n'existe aucun moyen de récupération, ni pour vous ni pour le fournisseur : c'est la contrepartie du chiffrement. Les expéditeurs doivent renvoyer leurs messages sous un nouveau trousseau.

Prévention : une copie de la dernière version du trousseau dans le gestionnaire de mots de passe, mise à jour à chaque rotation, et une seconde copie hors de cet appareil (coffre d'une personne de confiance ou second gestionnaire).
