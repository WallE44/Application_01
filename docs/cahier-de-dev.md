# Application_01 · Cahier de développement v2.0.3

Rédigé par Dev_A le 06/12/2026, d'après l'EDB v2 v1.0 et la SDB v2 v1.0 validées par user_01 le 06/12/2026 (contenu des EDB v2 v0.3 et SDB v2 v0.2). Ce cahier trace chaque exigence nouvelle ou modifiée de la SDB v2 jusqu'à sa preuve. Il est soumis à la validation de user_01 avant la recette (Rec_A). Le cahier de la v1 (v1.0.1) reste dans [cahier-de-dev-v1.md](cahier-de-dev-v1.md) : les exigences reprises sans changement y sont tracées, et leurs tests passent toujours (non-régression).

## 1. Synthèse

| Indicateur | Résultat |
| --- | --- |
| Exigences nouvelles EXG-17 à EXG-26 | 10 validées en simulation (API SNCF simulée) |
| Exigences modifiées EXG-08, EXG-11, EXG-12, EXG-14, EXG-15, EXG-16 | 6 validées en simulation |
| Règles de gestion RG-01, RG-02, RG-05, RG-06, RG-09 (modifiées) et RG-10 à RG-17 (nouvelles) | 13 validées |
| Exigences non fonctionnelles modifiées ENF-02 à ENF-11 | 8 validées en simulation, ENF-04 et ENF-11 à confirmer sur le téléphone |
| Tests unitaires | 91 / 91 réussis (62 de la v1 + 29 de la v2) |
| Couverture des règles de calcul (geo, rules, forecast, settings, weather, **stations, trains**) | 100 % des lignes, branches et fonctions (seuil bloquant) |
| Tests fonctionnels (Chromium, écran S21 Ultra 384 × 854, fuseau Europe/Paris) | 26 / 26 réussis (20 de la v1 + 6 de la v2) |
| Tests de recette v1 (non-régression) | 21 / 21 réussis |
| Version | 2.0.0 (`package.json`, `APP_VERSION`, `VERSION` du service worker) |

**Point d'attention principal (section 7) :** sans clé SNCF (site des clés en panne le 06/12), aucun appel réel à l'API SNCF n'a pu être fait. Le format des réponses simulées suit la documentation Navitia ; le premier essai avec la vraie clé, en recette, est le contrôle clé de la v2.

## 2. Choix techniques v2

| Sujet | Choix | Raison |
| --- | --- | --- |
| Données train | API SNCF (moteur Navitia), `GET https://api.sncf.com/v1/coverage/sncf/journeys` entre les 2 gares (`stop_area:SNCF:<code UIC>`) | Seul service temps réel accessible sans serveur (CORS vérifié le 06/12) |
| Théorique et temps réel | Deux appels par sens : `data_freshness=base_schedule` (choix des trains selon RG-12/RG-13, détection des suppressions) puis `realtime` (heures réelles, retards) ; fusion par numéro de train + départ théorique | En temps réel, Navitia ne propose plus un train supprimé : il faut le théorique pour l'afficher « supprimé » |
| Fenêtre de recherche | Matin : départs à partir de « limite − 3 h », 6 à 10 trajets. Soir : départs à partir de la limite, 4 à 8 trajets | Couvre la relation Saint-Nazaire → Nantes (≈ 45 min, ≈ 2 trains/h en pointe) |
| Modes exclus | `forbidden_uris[]` : Bus, Car, Taxi ; `direct_path=none` | Bus et cars hors périmètre (EDB) |
| Clé SNCF | Saisie dans Paramètres admin, stockée en IndexedDB, envoyée dans l'en-tête `Authorization` vers api.sncf.com uniquement | ENF-10 |
| Gares | Liste open data `gares-de-voyageurs` (data.sncf.com, 2 792 gares, ≈ 320 Ko), téléchargée à la première activation du train puis tous les 30 jours ; recherche et gare la plus proche calculées sur le téléphone | RG-10, ENF-09 : les coordonnées de A ne sont jamais envoyées |
| Cache trains | IndexedDB, par jour et par sens, avec l'heure d'appel ; au plus un appel par sens toutes les 2 min ; jours passés purgés | RG-16, quota (≈ 5 000 appels/jour annoncés) |
| Accueil | Météo affichée d'abord (cache puis réseau), blocs train remplis ensuite, en parallèle | ENF-04 : le train ne bloque pas le verdict |
| CSP | `connect-src` + `https://api.sncf.com https://data.sncf.com`, rien d'autre | ENF-03 |
| Mise à jour | `VERSION = 'v2.0.0'` dans `sw.js` (le workflow y ajoute le commit), 2 nouveaux fichiers dans le cache hors-ligne ; trajet et paramètres v1 complétés avec les valeurs par défaut v2 à la lecture | ENF-11 |

Nouveaux modules : `app/js/core/stations.js` (gares), `app/js/core/trains.js` (API SNCF, RG-11 à RG-14, RG-17). Modules modifiés : `forecast.js` (points de passage), `rules.js` (validation v2, vue « Demain »), `settings.js` (section Trains), `service.js` (rapport trains, notification), `notifier.js`, écrans Accueil, Mon trajet, Paramètres admin.

## 3. Traçabilité des exigences fonctionnelles

Légende : **U** = test unitaire (`tests/unit/v2-*.test.mjs`), **F** = test fonctionnel dans le navigateur (`tests/e2e/v2-trains.test.mjs`), **A** = à confirmer sur le S21 Ultra avec la vraie clé.

| ID | Exigence | Réalisation | Preuve | Statut |
| --- | --- | --- | --- | --- |
| EXG-08 (v2) | Météo en A, en chaque point de passage (ou mi-parcours), en B, aller et retour | `forecast.js` : `tripPoints`, `computeDay` | U « EXG-08 v2 : météo à chaque point… (de 6 à 14 points) » ; tests v1 inchangés sans point de passage | Validé |
| EXG-11 (v2) | Notification : verdict + 1er train du matin | `notifier.js` rafraîchit météo puis trains ; `notificationText` | U « RG-17 notification : verdict + 1er train du matin, ligne omise sans données train » | Validé (« au mieux », décision v1 maintenue) |
| EXG-12 (v2) | Sans réseau : verdict, trains, « mis à jour à HH:MM » | Caches météo et trains | U « RG-16 cache… hors-ligne = derniers trains » ; F « EXG-20 à EXG-22 » (réseau coupé : 2 trains affichés, « derniers trains connus ») | Validé |
| EXG-14 (v2) | Journaux, dont les appels SNCF, sans la clé | Type « Train » : nombre de trains, relation, sens, jour ; erreurs | U « EXG-20 / EXG-21 » (clé absente des journaux) ; F « EXG-25 » | Validé |
| EXG-15 (v2) | Thème sombre, nouveaux écrans compris | Couleurs v1 réutilisées (badges vert / orange / rouge) | Captures v2-01 à v2-05 | Validé (contrôle visuel) |
| EXG-16 (v2) | Réinitialisation : tout effacé, clé comprise | La clé est en IndexedDB, effacée par « Effacer et réinitialiser » de Chrome | README (procédure mise à jour) | Validé |
| EXG-17 | « Je prends le train », gare de départ par recherche | Écran Mon trajet, `searchStations` (sans accents, 2 caractères min.) | U « EXG-17 recherche par nom : « Saint-Naz » propose Saint-Nazaire en premier » ; F « EXG-17 à EXG-19 / EXG-24 » (code UIC 87481705 enregistré) | Validé |
| EXG-18 | Gare d'arrivée proposée = la plus proche de A, modifiable | `nearestStation` ; bouton « Proposer la gare la plus proche de A » | U « EXG-18 / RG-10 » (A place Royale → Nantes, 1,2 km) ; F (proposition, choix manuel de Chantenay, retour à la proposition) | Validé |
| EXG-19 | Marge 5 min par défaut, 0 à 60 | Champ entier, validé à l'enregistrement | U « EXG-24 / EXG-17 à EXG-19 validation » ; F (61 refusé avec message) | Validé |
| EXG-20 | Bloc « Train du matin » : 2 trains | `getTrainReport`, `trainBlock` | U « EXG-20 / EXG-21 » ; F « EXG-20 à EXG-22 accueil » | Validé en simulation, **A** |
| EXG-21 | Bloc « Train du soir » : 2 trains | Idem, sens inverse | Idem | Validé en simulation, **A** |
| EXG-22 | 1er train du matin en retard au-delà de la limite : orange « correspondance compromise » ; supprimé : rouge ; 2e jamais signalé | `trainState` | U « RG-14 / EXG-22 », « EXG-22 retard et suppression » ; F (retard 30 min orange, 2e non signalé, train du soir supprimé barré en rouge) | Validé |
| EXG-23 | Vue « Demain » | Onglets en haut de l'accueil, même écran pour le lendemain | U « RG-15 », « EXG-23 / RG-15 trains de demain », « Vue « Demain » météo » ; F « EXG-23 / RG-15 vue « Demain » le lundi, absente le vendredi » | Validé |
| EXG-24 | Jusqu'à 5 points de passage, ordre modifiable, 6e refusé | Section « Points de passage » : adresse, « Ma position », carte (« Placer un point ») ; ↑ ↓ ✕ ; tracé A → P1… → B | U « EXG-24… validation » ; F (5 ajoutés, 6e refusé avec message, suppression, déplacement, tracé) | Validé |
| EXG-25 | Clé masquée, « Tester la clé » en moins de 10 s | Champ mot de passe ; appel `GET /v1/coverage/sncf` avec délai de 10 s | U « EXG-25 test de la clé » ; F « EXG-25 clé SNCF masquée, testée… » | Validé en simulation, **A** avec la vraie clé |
| EXG-26 | Sans clé, clé refusée, API indisponible : pas de plantage, verdict affiché | Messages par cas : clé absente, refusée, quota, réseau, aucun train | U « ENF-06 / EXG-26 erreurs API SNCF classées », « EXG-26 sans clé, sans train… » ; F « EXG-26 / ENF-06… » | Validé |

## 4. Traçabilité des règles de gestion

| ID | Règle | Réalisation | Preuve (U) | Statut |
| --- | --- | --- | --- | --- |
| RG-01 (v2) | Distance = somme A→P1→…→B × coefficient | `cumulativeKm`, `tripMetrics` | « RG-01 / RG-02 v2 » | Validé |
| RG-02 (v2) | Heure de passage = départ + distance cumulée / vitesse ; le soir de B vers A, ordre inverse | `computeDay` (fraction parcourue) | « RG-01 / RG-02 v2 », « EXG-08 v2 » | Validé |
| RG-05 (v2) | Verdict = niveau max de tous les points (6 à 14) | `dayVerdict` inchangé, sur tous les points | « EXG-08 v2 » | Validé |
| RG-06 (v2) | Gants : min de tous les points | `glovesAdvice` inchangé | « EXG-08 v2 » | Validé |
| RG-09 (v2) | Aucun champ admin vide, sauf la clé SNCF | `validateSettings` | « RG-09 v2 paramètres » | Validé |
| RG-10 | Gare la plus proche de A, calcul local | `nearestStation` | « EXG-18 / RG-10 » | Validé |
| RG-11 | Limites du matin et du soir | `morningLimit`, `eveningLimit` | « RG-11 limites… (exemples de la SDB) » : 09:00 − 5 → 08:55 ; 18:00 + 25 + 5 → 18:30 | Validé |
| RG-12 | 1er train arrivant ≤ limite, 2e = le suivant | `selectMorning` | « RG-12 trains du matin… » (exemple SDB, arrivée pile à la limite acceptée) | Validé |
| RG-13 | 1er train partant ≥ limite, 2e = le suivant | `selectEvening` | « RG-13 trains du soir… » | Validé |
| RG-14 | État : à l'heure, retard de N min, supprimé, « selon SNCF, mis à jour à HH:MM » | `trainState`, `trainBlock` | « RG-14 / EXG-22 » ; F (mention « Selon SNCF, mis à jour à 07:00 ») | Validé |
| RG-15 | « Demain » seulement si le lendemain est travaillé | `homeViews` | « RG-15… » (jeudi → jeudi + vendredi ; vendredi → vendredi seul ; dimanche → lundi) | Validé |
| RG-16 | Rafraîchi à l'ouverture, au changement d'onglet, avant la notification ; 1 appel / sens / 2 min ; périmé après 30 min | `getTrainReport` | « RG-16 cache 2 min par sens… » ; F (Actualiser dans les 2 min : aucun appel) | Validé |
| RG-17 | Notification : ligne verdict + « Train HH:MM → HH:MM, état » ; omise sans données | `notificationText`, `trainNotificationLine` | « RG-17 ligne train… », « RG-17 notification… » | Validé |

## 5. Traçabilité des exigences non fonctionnelles

| ID | Exigence | Preuve | Statut |
| --- | --- | --- | --- |
| ENF-02 (v2) | Point clos (option A) | Aucun changement de code ; limite décrite dans le README | Clos (décision user_01 du 06/12) |
| ENF-03 (v2) | CSP : en plus api.sncf.com et data.sncf.com, rien d'autre | F « EXG-25… CSP limitée aux domaines SNCF » (liste `connect-src` comparée exactement) ; REC-T01 v1 (aucune requête en clair) | Validé |
| ENF-04 (v2) | Accueil < 2 s ; trains < 4 s sans bloquer le verdict | Verdict dessiné avant la fin des appels SNCF ; appels des 2 sens en parallèle | Validé en local, **A en 4G** |
| ENF-06 (v2) | Erreurs SNCF : message clair | U « ENF-06 / EXG-26 erreurs API SNCF classées » (clé absente, 401/403, 429, 5xx, réseau, réponse illisible, délai) ; F « EXG-26 / ENF-06 » ; aucune erreur JavaScript dans les 26 tests | Validé |
| ENF-08 (v2) | Tests RG-01 à RG-17, couverture 100 %, API simulée | `npm run test:unit` bloquant sous 100 % ; simulateur `tests/helpers/fake-sncf.mjs` au format Navitia ; extrait réel de la liste des gares (`tests/fixtures/gares-extrait.json`, relevé le 06/12) | Validé |
| ENF-09 (v2) | Vers l'API SNCF : seulement les codes des 2 gares et la date | U « ENF-09 / ENF-10 URL… » ; F (aucune coordonnée dans les requêtes *.sncf.com) | Validé |
| ENF-10 | Clé : téléphone seulement, jamais dans le dépôt, les journaux, une URL, une capture ; masquée | U et F : clé absente des URL et des journaux, champ de type mot de passe ; aucune clé dans le dépôt (clé de test fictive) | Validé |
| ENF-11 | Version 2.0.0, nouveau service worker, données v1 conservées | U « RG-09 v2 paramètres… données v1 conservées » ; trajet v1 complété à la lecture (train désactivé, 0 point de passage) ; REC-T06 v1 (nouvelle version livrée) | Validé en simulation, **A : passage réel v1.0.1 → v2.0.0 sur le téléphone** |

## 6. Interprétations validées par user_01 le 06/12/2026

Ces points précisent ce que la SDB v2 ne dit pas. user_01 les a tous acceptés le 06/12/2026, sauf I-04, modifié : **trains directs seulement**.

| N° | Sujet | Choix de Dev_A |
| --- | --- | --- |
| I-01 | Mesure du retard (RG-14) | Le matin, retard à l'**arrivée** en gare (c'est elle qui compte pour enchaîner avec A→B). Le soir, retard au **départ** (heure où il faut être en gare). |
| I-02 | Train absent du temps réel sans être signalé supprimé | Affiché « horaire théorique » plutôt que « à l'heure », pour ne pas affirmer une information non publiée. C'est aussi l'état des trains de la vue « Demain » tant que la SNCF n'a rien publié. |
| I-03 | Aucun train n'arrive avant la limite du matin | Message « Aucun train n'arrive avant HH:MM. Train suivant : » puis le premier train après la limite, présenté comme secours. |
| I-04 | Train avec correspondance | **Décision user_01 : oublier les correspondances, trains directs seulement.** La recherche demande `max_nb_transfers=0` et tout itinéraire avec correspondance est ignoré (preuve U « Lecture des itinéraires : … trains directs seulement (I-04) », U « ENF-09 / ENF-10 URL »). L'EDB v2 (« train avec correspondance affiché ») est à corriger par manager_A. |
| I-05 | Bus et cars TER | Exclus de la recherche (hors périmètre). |
| I-06 | Limite du soir | Arrondie à la minute supérieure (18:29:20 → 18:30). Validé : le détail à la minute suffit. |
| I-07 | Gare d'arrivée proposée | Recalculée quand A change, tant que user_01 n'a pas choisi une autre gare à la main ; bouton pour revenir à la proposition. |
| I-08 | Gares à plusieurs codes UIC | Le premier code de la liste open data est retenu (cas de quelques grandes gares, pas de Saint-Nazaire ni de Nantes). |
| I-09 | Points de passage | Nommés P1 à P5 dans l'ordre du trajet A→B (adresse en info-bulle) ; avec au moins un point, le point automatique à mi-parcours disparaît. |
| I-10 | Notification | La ligne train donne les horaires théoriques suivis de l'état (ex. « Train 07:42 → 08:25, retard de 6 min »). |
| I-11 | Consommation de l'API | 2 appels par sens et par rafraîchissement (théorique + temps réel), soit 4 à l'ouverture ; avec le cache de 2 min, quelques dizaines d'appels par jour, loin des 5 000 annoncés. |
| I-12 | Onglet choisi | L'onglet « Demain » reste sélectionné pendant la session ; il revient sur « Aujourd'hui » s'il n'a plus lieu d'être. |

## 7. Risques et points ouverts (à remonter à manager_A)

1. **Clé SNCF non disponible (bloquant pour la recette réelle, pas pour la PR).** Le format réel de la réponse avec clé n'a pas pu être observé. Points à contrôler au premier appel réel : identifiants de gare `stop_area:SNCF:87481705` et `stop_area:SNCF:87481002`, en-tête `Authorization` contenant la clé seule, champs `base_departure_date_time` en temps réel, statut `NO_SERVICE` des trains supprimés. Déjà vérifié le 06/12 depuis le navigateur du PC de user_01 : CORS d'api.sncf.com avec l'en-tête `Authorization` (refus 401 sans clé valide) et format exact de la liste des gares.
2. **Repli sans clé** (flux open data + tâche GitHub nocturne) : non développé, conformément à la SDB, sauf décision de user_01.

## 8. Anomalies trouvées et corrigées pendant le développement

| Anomalie | Correction | Test |
| --- | --- | --- |
| Deux rendus de l'accueil en même temps (double appui sur « Actualiser ») : le plus ancien pouvait réafficher « Mise à jour… » par-dessus le plus récent | Chaque rendu porte un numéro ; seul le dernier lancé écrit l'écran | F « EXG-20 à EXG-22 », 6 passages consécutifs OK |
| Test fonctionnel instable : après « Actualiser », l'attente pouvait trouver l'ancien bouton déjà actif | Le test attend le nouveau rendu (ancien bouton marqué) | F « EXG-20 à EXG-22 », 3 passages consécutifs OK |
| Attribut `data-compromised="null"` posé sur les trains non concernés | Attribut posé seulement quand la correspondance est compromise | F « EXG-20 à EXG-22 » |
| Libellé « prévu » trompeur pour l'heure temps réel | Renommé « temps réel HH:MM → HH:MM » | Capture v2-03 |

## 8 bis. Demande de user_01 du 06/12/2026 (après relecture de la PR)

« Les informations pour les vêtements de pluie sont les plus importantes, mets-les en haut, les informations de trains ensuite, et après le détail du trajet avec les points de passage. »

L'écran Accueil de la SDB v2 prévoyait l'ordre de la journée (train du matin, verdict, points aller, points retour, train du soir). Nouvel ordre, dans les onglets Aujourd'hui et Demain : **1. verdict pluie et gants**, **2. Train du matin**, **3. Train du soir**, **4. « Détail du trajet »** (résumé distance / vitesse / durée / nombre de points de passage, tableau Aller, tableau Retour), puis le bouton Actualiser. À reporter dans la SDB v2 (écran Accueil) par manager_A.

Preuve : F « EXG-20 à EXG-22 accueil » (ordre contrôlé : verdict, train du matin, train du soir, aller, retour) ; capture v2-03.

## 8 ter. Tests sur l'API SNCF réelle (demande de user_01 du 06/12/2026)

user_01 demande des tests sur l'API SNCF réelle, en plus des réponses simulées, et **attend que l'API soit disponible (clé obtenue) avant de passer à la recette**. Ils sont dans `tests/sncf-reel/api-sncf-reelle.test.mjs` et se lancent avec `npm run test:sncf`. La clé est lue dans la variable d'environnement `SNCF_KEY` de la machine qui lance les tests. Elle n'est jamais écrite dans le dépôt, dans un fichier ni dans la sortie des tests (ENF-10). Ces tests ne tournent pas dans GitHub Actions, car la clé devrait y être stockée en secret, hors du téléphone.

| Test | Contrôle | Clé |
| --- | --- | --- |
| R-01 | Liste des gares réelle : Saint-Nazaire = 87481705, Nantes = 87481002, gare la plus proche de la place Royale = Nantes | Non |
| R-02 | Une clé invalide donne « Clé refusée » | Non |
| R-03 | La clé de user_01 est acceptée en moins de 10 s (EXG-25) | Oui |
| R-04 | Les identifiants `stop_area:SNCF:87481705` et `stop_area:SNCF:87481002` existent | Oui |
| R-05 | Format réel de `/journeys`, matin et soir, théorique et temps réel : trains directs seulement, numéro présent, heure théorique présente en temps réel, chaque itinéraire lu par l'app, réponse en moins de 4 s | Oui |
| R-06 | RG-12 / RG-13 sur les données réelles du prochain jour ouvré (09:00 et 18:00, marge 5 min) : 2 trains trouvés matin et soir, horaires affichés dans la sortie | Oui |

État au 06/12/2026 : non lancés, faute de clé, et l'environnement de développement n'a pas accès à Internet. Sans clé, R-03 à R-06 sont ignorés (« skip ») et le signalent.

## 9. Vérifications à faire sur le Samsung S21 Ultra (recette, avec la clé de user_01)

1. Mettre à jour l'application (rouvrir l'app installée) : la v2 s'affiche, trajet et réglages v1 conservés (ENF-11).
2. Paramètres admin → Trains : coller la clé, « Tester la clé » → « Clé valide » en moins de 10 s (EXG-25).
3. Mon trajet : activer le train, gare de départ Saint-Nazaire, vérifier la gare d'arrivée proposée, enregistrer.
4. Accueil un jour travaillé : blocs « Train du matin » et « Train du soir » cohérents avec SNCF Connect (horaires, retards) en moins de 4 s en 4G (EXG-20, EXG-21, ENF-04).
5. Un soir précédant un jour travaillé : onglet « Demain » (EXG-23).
6. Notification de 7h30 : ligne train présente (EXG-11, RG-17).
7. Tests D02 à D13 de la v1, repris dans la recette v2.

## 10. Captures d'écran (viewport S21 Ultra)

Générées par les tests fonctionnels dans `docs/captures/` : `v2-01-parametres-trains`, `v2-02-mon-trajet-train-points`, `v2-03-accueil-trains` (retard avec correspondance compromise, train supprimé), `v2-04-accueil-demain`, `v2-05-sans-train`.

## 11. Reproduire les preuves

```bash
npm run test:unit      # 91 tests + couverture 100 % des règles de calcul
npm install --no-save playwright && npx playwright install chromium
npm run test:e2e       # 26 tests fonctionnels (API SNCF, gares, météo, adresses simulées)
npm run test:recette   # 21 tests de recette v1 (non-régression)
```

## Historique

| Version | Date | Auteur | Changement |
| --- | --- | --- | --- |
| v1.0 | 26/11/2026 | Dev_A | Première version, d'après la SDB v0.1 |
| v1.0.1 | 27/11/2026 | Dev_A | Corrections de la recette v1.0 |
| v2.0 | 06/12/2026 | Dev_A | v2 : trains (API SNCF), gares, vue « Demain », 5 points de passage, d'après la SDB v2 v1.0 |
| v2.0.1 | 06/12/2026 | Dev_A | Accueil réordonné à la demande de user_01 : pluie, trains, détail du trajet (section 8 bis) ; test « Actualiser » fiabilisé |
| v2.0.3 | 06/12/2026 | Dev_A | Tests sur l'API SNCF réelle R-01 à R-06 (section 8 ter), à lancer dès que la clé est disponible |
| v2.0.2 | 06/12/2026 | Dev_A | Interprétations I-01 à I-12 validées par user_01 ; I-04 modifié : trains directs seulement ; rendus concurrents de l'accueil corrigés |
