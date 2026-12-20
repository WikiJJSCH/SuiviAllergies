# Mon suivi allergies

Version web du calendrier de suivi des traitements. Elle fonctionne sur ordinateur et dans le navigateur d'un téléphone, sans installation d'Expo Go.

## Développement

```bash
npm ci
npm run web
```

## Publication sur GitHub Pages

Le workflow `.github/workflows/pages.yml` construit le site à chaque changement sur la branche `main`. Dans les réglages du dépôt GitHub, ouvrir **Settings → Pages** et sélectionner **GitHub Actions** comme source. Le site sera accessible à l'adresse `https://<compte>.github.io/<nom-du-depot>/`.

Pour vérifier l'export localement :

```bash
$env:GITHUB_PAGES_BASE_PATH = '/<nom-du-depot>'
npm run build:web
```

La configuration ajuste automatiquement le chemin des ressources pour le sous-répertoire du dépôt.

## Données et limites

Les données de suivi restent dans le stockage de ce navigateur. Elles ne sont ni synchronisées entre appareils ni sauvegardées sur GitHub. Un autre navigateur ou la suppression des données du site affichera un journal vide : exportez régulièrement le journal en Excel ou PDF pour conserver une copie. Les fichiers exportés contiennent des données de santé.

Sur le web, le PDF s'obtient avec **Journal → Ouvrir le journal imprimable**, puis la fonction d'impression du navigateur. Les rendez-vous peuvent être exportés sous forme de fichier `.ics` ; l'ajout direct au calendrier iPhone est propre à une application native.
