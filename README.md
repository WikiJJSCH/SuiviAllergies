# Mon suivi allergies

Version web du calendrier de suivi des traitements. Elle fonctionne sur ordinateur et dans le navigateur d'un téléphone, sans installation d'Expo Go.

## Développement

```bash
npm ci
npm run web
```

## Publication sur le serveur personnel

L'interface web sera servie à `https://jjsch.ddns.net/suiviallergies/` et l'API à `https://jjsch.ddns.net/suiviallergies-api/`. Les deux chemins passent par Caddy vers le même processus Node.js. La base SQLite est un fichier privé sur le serveur.

Pour vérifier l'export localement :

```bash
$env:WEB_BASE_PATH = '/suiviallergies'
$env:EXPO_PUBLIC_API_URL = 'https://jjsch.ddns.net/suiviallergies-api'
npm run build:web
```

La configuration ajuste les chemins des ressources pour le sous-répertoire public. Le dossier `dist` et le dossier `server` doivent être présents ensemble sur le serveur.

## Transfert depuis GitHub Pages

Ouvrir l'ancien site dans le navigateur qui contient le journal, puis utiliser **Journal → Exporter mes données pour transfert**. Conserver le fichier JSON téléchargé. Après la création du compte sur le nouveau site, utiliser **Journal → Importer un fichier de transfert**, choisir ce fichier, puis attendre le message **Journal synchronisé**. Vérifier ensuite quelques journées et les coordonnées du médecin. L'import remplace le journal actuel du compte ; le fichier JSON contient des données de santé et doit rester privé.

Les deux sites n'ont pas la même adresse : le nouveau site ne peut pas lire automatiquement les données enregistrées par l'ancien dans le navigateur. Garder l'ancien site disponible jusqu'à la fin du transfert.

## API SQLite

Voir [server/README.md](server/README.md) pour l'installation de l'API Node.js derrière Caddy, la base SQLite, les clés Web Push et le démarrage du service. Le fichier SQLite et les clés privées restent exclusivement sur le serveur et sont exclus de Git.

Au premier accès avec un compte, si le compte est vide, le journal présent dans le navigateur est importé automatiquement. Un compte déjà renseigné conserve ses données serveur. L'application utilise une version de journal pour signaler un conflit si deux appareils modifient simultanément les mêmes données.

Pour les notifications sur iPhone, ajouter le site à l'écran d'accueil, ouvrir l'application depuis son icône puis autoriser les notifications dans **Traitement**. Le rappel est envoyé si aucune prise n'est renseignée après le délai choisi. Le délai se règle dans l'application. Les notifications exigent que le serveur API et son processus de rappel restent en marche.

Le bouton de calendrier prépare un lien `webcal:` pour abonner Calendrier iOS à tous les rendez-vous. L'abonnement est en lecture seule et son URL privée donne accès aux détails des rendez-vous à quiconque la possède.

## Données et limites

Dans la version avec compte, les données sont stockées dans SQLite sur le serveur personnel et synchronisées entre les appareils connectés. Elles ne sont pas sauvegardées sur GitHub. Exportez régulièrement le journal en Excel ou PDF pour conserver une copie indépendante. Les fichiers exportés contiennent des données de santé.

L'usage par plusieurs personnes implique un examen du cadre de l'hébergement de données de santé et des protections opérationnelles du serveur avant ouverture des inscriptions.

Sur le web, le PDF s'obtient avec **Journal → Ouvrir le journal imprimable**, puis la fonction d'impression du navigateur.
