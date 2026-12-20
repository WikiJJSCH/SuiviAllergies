# API Suivi Allergies

Serveur Node.js qui sert l'interface web et l'API de synchronisation MariaDB, les abonnements Calendrier et les notifications Web Push. À déployer derrière Caddy. Node.js 22 ou plus récent et MariaDB sont requis.

## Préparation

Créer une base et un utilisateur dédiés dans MariaDB, avec un mot de passe généré sur le serveur :

```sql
CREATE DATABASE suivi_allergies CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'suivi_allergies'@'localhost' IDENTIFIED BY 'mot-de-passe-a-generer';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, INDEX, REFERENCES ON suivi_allergies.* TO 'suivi_allergies'@'localhost';
```

Si Node.js se connecte par TCP sur `127.0.0.1`, adapter l'hôte du compte MariaDB à `127.0.0.1` selon la configuration du serveur.

```bash
cd mobile
npm ci
WEB_BASE_PATH=/suiviallergies EXPO_PUBLIC_API_URL=https://jjsch.ddns.net/suiviallergies-api npm run build:web
cd server
npm ci
cp .env.example .env
npx web-push generate-vapid-keys
```

Renseigner `server/.env` : accès MariaDB, URL publique, origine du site, clés VAPID et adresse de contact `mailto:`. Les inscriptions sont fermées par défaut (`REGISTRATION_CODE=disabled`). Pour créer un compte pendant une phase autorisée, définir temporairement un code long et aléatoire, s'inscrire, puis remettre `disabled`. Ne jamais placer ces valeurs dans le dépôt. Le serveur crée ses tables `sa_*` au démarrage.

## Caddy

Ajouter ces règles au bloc existant de `jjsch.ddns.net` :

```caddy
handle /suiviallergies-api {
    redir /suiviallergies-api/ 301
}
handle_path /suiviallergies-api/* {
    reverse_proxy 127.0.0.1:4100
}
handle /suiviallergies {
    redir /suiviallergies/ 301
}
handle_path /suiviallergies/* {
    reverse_proxy 127.0.0.1:4100
}
```

`handle_path` retire les préfixes avant de transmettre les requêtes. Le serveur Node.js écoute uniquement sur `127.0.0.1`. Caddy fournit HTTPS. L'interface et l'API ont ainsi la même origine.

## Lancement

```bash
npm start
```

Configurer le gestionnaire de services du serveur pour relancer le processus après un redémarrage. Le même processus vérifie les rappels chaque minute ; il ne faut en exécuter qu'un seul exemplaire. Vérifier que `https://jjsch.ddns.net/suiviallergies-api/health` renvoie `{"ok":true}` et que `https://jjsch.ddns.net/suiviallergies/` affiche l'application.

## Fonctionnement

- Un code d'inscription défini dans `.env` limite la création de comptes. Les mots de passe sont hachés avec bcrypt ; les sessions sont des jetons aléatoires de 30 jours dont seul le hachage est conservé en base. Le navigateur conserve la session dans un cookie `HttpOnly`, `Secure` et `SameSite=Strict`, limité au chemin de l'API.
- Chaque utilisateur possède son journal, ses abonnements Web Push et ses liens de calendrier. Les requêtes d'écriture du journal vérifient sa version pour détecter les modifications concurrentes.
- Un rappel part si la prise n'a pas été renseignée à l'heure prescrite plus le délai configuré. Le serveur n'envoie qu'un rappel par journée et ne rattrape pas les rappels vieux de plus de deux heures.
- Les liens `webcal:` sont des accès privés par jeton à un calendrier en lecture seule. La possession du lien donne accès aux rendez-vous ; communiquer ce lien seulement aux appareils voulus.
- Prévoir des sauvegardes MariaDB régulières, ainsi qu'une procédure de restauration. GitHub ne contient aucune donnée de santé.
- Avant d'ouvrir l'application à plusieurs personnes, vérifier les obligations françaises d'hébergement des données de santé et la sécurité du serveur personnel.
