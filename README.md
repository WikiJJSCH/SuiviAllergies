# Mon suivi allergies

Version web du calendrier de suivi des traitements. Elle fonctionne sur ordinateur et dans le navigateur d'un téléphone, sans installation d'Expo Go.

## Développement

```bash
npm ci
npm run web
```

## Publication sur GitHub Pages

Le workflow `.github/workflows/pages.yml` construit le site à chaque changement sur la branche `main`. L'interface est publiée à `https://wikijjsch.github.io/SuiviAllergies/`. Son API est prévue à `https://jjsch.ddns.net/suiviallergies-api`.

Pour vérifier l'export localement :

```bash
$env:GITHUB_PAGES_BASE_PATH = '/<nom-du-depot>'
$env:EXPO_PUBLIC_API_URL = 'https://jjsch.ddns.net/suiviallergies-api'
npm run build:web
```

La configuration ajuste automatiquement le chemin des ressources pour le sous-répertoire du dépôt. Le déploiement de la nouvelle version avec compte doit attendre que l'API soit installée et disponible.

## API MariaDB

Voir [server/README.md](server/README.md) pour l'installation de l'API Node.js derrière Caddy, la création de la base MariaDB, les clés Web Push et le démarrage du service. L'interface GitHub Pages communique avec cette API par HTTPS. Les identifiants MariaDB et les clés privées restent exclusivement sur le serveur dans `server/.env`.

Au premier accès avec un compte, si le compte est vide, le journal présent dans le navigateur est importé automatiquement. Un compte déjà renseigné conserve ses données serveur. L'application utilise une version de journal pour signaler un conflit si deux appareils modifient simultanément les mêmes données.

Pour les notifications sur iPhone, ajouter le site à l'écran d'accueil, ouvrir l'application depuis son icône puis autoriser les notifications dans **Traitement**. Le rappel est envoyé si aucune prise n'est renseignée après le délai choisi. Le délai se règle dans l'application. Les notifications exigent que le serveur API et son processus de rappel restent en marche.

Le bouton de calendrier prépare un lien `webcal:` pour abonner Calendrier iOS à tous les rendez-vous. L'abonnement est en lecture seule et son URL privée donne accès aux détails des rendez-vous à quiconque la possède.

## Données et limites

Dans la version avec compte, les données sont stockées dans MariaDB sur le serveur personnel et synchronisées entre les appareils connectés. Elles ne sont pas sauvegardées sur GitHub. Exportez régulièrement le journal en Excel ou PDF pour conserver une copie indépendante. Les fichiers exportés contiennent des données de santé.

Sur le web, le PDF s'obtient avec **Journal → Ouvrir le journal imprimable**, puis la fonction d'impression du navigateur.
