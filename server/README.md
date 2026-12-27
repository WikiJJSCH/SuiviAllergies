# API Suivi Allergies

Serveur Node.js qui sert l'interface web et l'API de synchronisation SQLite, les abonnements Calendrier et les notifications Web Push. À déployer derrière Caddy. Node.js 22.23 ou plus récent est requis.

## Préparation

SQLite est intégré à Node.js. Le serveur crée le fichier `server/data/suivi-allergies.sqlite` et les tables au premier démarrage. Le dossier `data` est privé et exclu de Git.

```bash
cd mobile
npm ci
WEB_BASE_PATH=/suiviallergies EXPO_PUBLIC_API_URL=https://jjsch.ddns.net/suiviallergies-api npm run build:web
cd server
npm ci
npm run setup
```

La commande `setup` crée `server/.env` avec les clés Web Push et les adresses du serveur, sans afficher les clés privées. Les inscriptions sont fermées par défaut (`REGISTRATION_CODE=disabled`). Pour créer le compte personnel, utiliser `npm run registration:open`, redémarrer le service et lire le code temporaire dans `server/registration-code.txt` depuis le serveur. Après inscription, utiliser `npm run registration:close` et redémarrer le service. Ne jamais placer `.env`, `registration-code.txt` ou `data` dans le dépôt.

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

Le fichier `suivi-allergies.service` permet de démarrer l'API avec `systemd --user` sur le serveur actuel. Après avoir copié ce fichier dans `~/.config/systemd/user/`, utiliser `systemctl --user daemon-reload` puis `systemctl --user enable --now suivi-allergies`. Pour que le service survive à la fermeture de la session et redémarre avec la machine, un administrateur doit exécuter une fois `sudo loginctl enable-linger julien`.

## Fonctionnement

- Un code d'inscription défini dans `.env` limite la création de comptes. Les mots de passe sont hachés avec bcrypt ; les sessions sont des jetons aléatoires de 30 jours dont seul le hachage est conservé en base. Le navigateur conserve la session dans un cookie `HttpOnly`, `Secure` et `SameSite=Strict`, limité au chemin de l'API.
- Chaque utilisateur possède son journal, ses abonnements Web Push et ses liens de calendrier. Les requêtes d'écriture du journal vérifient sa version pour détecter les modifications concurrentes.
- Un rappel part si la prise n'a pas été renseignée à l'heure prescrite plus le délai configuré. Le serveur n'envoie qu'un rappel par journée et ne rattrape pas les rappels vieux de plus de deux heures.
- Les liens `webcal:` sont des accès privés par jeton à un calendrier en lecture seule. La possession du lien donne accès aux rendez-vous ; communiquer ce lien seulement aux appareils voulus.
- Prévoir des sauvegardes SQLite régulières, ainsi qu'une procédure de restauration. Avec l'outil `sqlite3`, la commande `.backup` crée une copie cohérente même quand l'application est active : `sqlite3 data/suivi-allergies.sqlite ".backup 'sauvegarde.sqlite'"`. Protéger la sauvegarde comme la base. GitHub ne contient aucune donnée de santé.
- Avant d'ouvrir l'application à plusieurs personnes, vérifier les obligations françaises d'hébergement des données de santé et la sécurité du serveur personnel.
