# Application_01 · Les Roues au sec

Application web installable (PWA) pour Android (Samsung S21 Ultra) qui répond chaque matin à une question : **faut-il prendre ses vêtements de pluie pour l'aller et le retour du travail ?**

- Trajet A → B saisi par adresse, sur la carte ou par « ma position » ; horaires matin et soir ; jours de travail.
- Mode à pied, trottinette, vélo (vitesses réglées par l'admin) ou vitesse manuelle.
- Météo Open-Meteo en A, en 1 à 5 points de passage (ou à mi-parcours) et en B, à l'heure de passage, à l'aller et au retour.
- v2 : train pour rejoindre A (API SNCF) : 2 trains le matin et le soir, retards et suppressions ; vue « Demain » si le lendemain est travaillé.
- Verdict à 3 niveaux (pas nécessaire, conseillée, indispensable), risque de pluie maximal, conseil gants hiver ou été.
- Notification quotidienne (7h30 par défaut, avec le 1er train du matin), fonctionnement hors-ligne avec la dernière prévision horodatée.
- Deux profils : administrateur (paramètres, comptes, journaux) et utilisateur.
- Sans serveur : toutes les données restent sur le téléphone. Français, unités métriques, thème sombre.

Documents de référence : EDB v2 et SDB v2 v1.0 (validées le 06/12/2026), [cahier de développement v2](docs/cahier-de-dev.md) ([v1](docs/cahier-de-dev-v1.md)), [cahier de recette](docs/cahier-de-recette.md).

## Utiliser l'application

1. Ouvrir l'adresse GitHub Pages du dépôt dans **Chrome** sur le téléphone.
2. Menu ⋮ → **Ajouter à l'écran d'accueil** → **Installer**.
3. Au premier lancement, créer le compte administrateur, puis renseigner « Mon trajet ».
4. Dans « Préférences », activer les notifications.
5. Trains (facultatif) : l'administrateur colle sa clé API SNCF (gratuite, https://numerique.sncf.com/startup/api/token-developpeur/) dans Paramètres admin → Trains et la teste ; puis, dans « Mon trajet », cocher « Je prends le train » et choisir les gares. La clé reste sur le téléphone ; sans clé, l'application fonctionne sans le bloc train.

## Mot de passe administrateur oublié

L'application n'a pas de serveur : aucun mot de passe ne peut être récupéré ni réinitialisé à distance. S'il n'existe pas d'autre compte administrateur :

1. Dans Chrome sur le téléphone, ouvrir l'adresse de l'application, puis ⋮ → **Paramètres** → **Paramètres des sites** → **Toutes les données des sites**.
2. Rechercher `walle44.github.io`, puis **Effacer et réinitialiser**.
3. Rouvrir l'application : l'écran de premier lancement réapparaît. Créer de nouveau le compte administrateur, puis ressaisir le trajet, les paramètres et la clé API SNCF (tout a été effacé, clé comprise).

Conseil : créer un second compte administrateur de secours, ou noter le mot de passe dans un gestionnaire de mots de passe.

## Limites connues

- Le mode administrateur est un écran de réglages protégé par mot de passe, pas une barrière de sécurité : une personne ayant le téléphone déverrouillé et les outils de développement de Chrome pourrait le contourner. Risque accepté et point ANO-02 clos par user_01 le 06/12/2026 (un seul utilisateur, sur son propre téléphone).
- La notification est envoyée « au mieux » : sans serveur, Chrome choisit le moment quand l'application est fermée.
- Les retards affichés sont ceux publiés par la SNCF au moment de la mise à jour (« selon SNCF, mis à jour à HH:MM »).

## Développement

Aucune dépendance de production, aucun outil de compilation : les fichiers de `app/` sont servis tels quels.

```bash
npm start              # serveur local sur http://127.0.0.1:8080/
npm run test:unit      # tests unitaires + couverture 100 % exigée sur les règles de calcul
npm run test:e2e       # tests fonctionnels dans Chromium (viewport S21 Ultra), services externes simulés
npm run test:recette   # tests de recette
SNCF_KEY=<clé> npm run test:sncf   # tests sur l'API SNCF réelle (clé jamais écrite dans un fichier)
npm test               # les trois
```

Les tests fonctionnels utilisent Playwright (`npm install --no-save playwright` puis `npx playwright install chromium` si besoin).

| Dossier | Contenu |
| --- | --- |
| `app/js/core/` | Règles métier pures (RG-01 à RG-17), météo, adresses, gares, trains (API SNCF), comptes, journaux, stockage |
| `app/js/ui/` | Écrans et navigation |
| `app/sw.js` | Service worker : hors-ligne et notification en arrière-plan |
| `app/vendor/leaflet/` | Carte Leaflet 1.9.4 (licence BSD-2) |
| `tests/unit/`, `tests/e2e/`, `tests/recette/` | Tests unitaires, fonctionnels et de recette |
| `tests/helpers/fake-sncf.mjs` | API SNCF simulée (format Navitia) : l'environnement de développement n'a pas accès à l'API |
| `docs/` | Cahier de développement et captures d'écran |

## Publication

Le workflow `.github/workflows/ci-pages.yml` lance les tests à chaque pull request et publie `app/` sur GitHub Pages à chaque fusion sur `main`. Activation unique : **Settings → Pages → Source : GitHub Actions**.
