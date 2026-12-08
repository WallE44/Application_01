# Application_01 · Cahier de développement v2.2.0

Rédigé par Dev_A le 06/12/2026, d'après l'EDB v2 v1.0 et la SDB v2 v1.0 validées par user_01 le 06/12/2026 (contenu des EDB v2 v0.3 et SDB v2 v0.2). Ce cahier trace chaque exigence nouvelle ou modifiée de la SDB v2 jusqu'à sa preuve. Il est soumis à la validation de user_01 avant la recette (Rec_A). Le cahier de la v1 (v1.0.1) reste dans [cahier-de-dev-v1.md](cahier-de-dev-v1.md) : les exigences reprises sans changement y sont tracées, et leurs tests passent toujours (non-régression).

## 1. Synthèse

| Indicateur | Résultat |
| --- | --- |
| Exigences nouvelles EXG-17 à EXG-26 | 10 validées en simulation (API SNCF simulée) |
| Exigences modifiées EXG-08, EXG-11, EXG-12, EXG-14, EXG-15, EXG-16 | 6 validées en simulation |
| Règles de gestion RG-01, RG-02, RG-05, RG-06, RG-09 (modifiées) et RG-10 à RG-17 (nouvelles) | 13 validées |
| Exigences non fonctionnelles modifiées ENF-02 à ENF-11 | 8 validées en simulation, ENF-04 et ENF-11 à confirmer sur le téléphone |
| Tests unitaires | 108 / 108 réussis (62 de la v1 + 46 de la v2) |
| Recette v2 (Rec_A, PR 6) | 15 / 15 réussis après corrections, plus aucun constat ANO-V2 (section 8 quinquies) |
| Couverture des règles de calcul (geo, rules, forecast, settings, weather, **stations, trains, gtfsrt, opendata**) et du script `scripts/horaires-sncf.mjs` | 100 % des lignes, branches et fonctions (seuil bloquant) |
| Tests fonctionnels (Chromium, écran S21 Ultra 384 × 854, fuseau Europe/Paris) | 31 / 31 réussis (20 de la v1 + 11 de la v2) |
| Tests de recette v1 (non-régression) | 21 / 21 réussis |
| Version | 2.2.0 (`package.json`, `APP_VERSION`, `VERSION` du service worker) |

**Point d'attention principal (sections 7 et 8 quater) :** le site des clés SNCF est toujours en panne le 08/12. Sur décision de user_01 (« Les deux »), l'application fonctionne désormais **sans clé**, avec les données ouvertes de la SNCF (horaires préparés chaque nuit et flux des retards en temps réel). L'API SNCF avec clé reste disponible en option ; ses tests réels R-03 à R-06 attendent toujours la clé.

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
| CSP | `connect-src` + `https://api.sncf.com https://data.sncf.com https://proxy.transport.data.gouv.fr`, rien d'autre | ENF-03 |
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
| ENF-03 (v2) | CSP : en plus api.sncf.com, data.sncf.com et proxy.transport.data.gouv.fr (flux temps réel ouvert), rien d'autre | F « EXG-25… CSP limitée aux domaines SNCF » (liste `connect-src` comparée exactement) ; REC-T01 v1 (aucune requête en clair) | Validé |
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
2. **Repli sans clé** : développé le 08/12 sur décision de user_01 (section 8 quater). La SDB v2 et l'EDB v2 (fournisseur « Open data SNCF », nouvelle source de données, tâche nocturne) sont à mettre à jour par manager_A.
3. **Retards du flux ouvert** : le flux ne contient que les trains suivis en temps réel ; un train absent est affiché « à l'heure » (I-14). À comparer avec SNCF Connect en recette.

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

## 8 quater. Repli sans clé : données ouvertes SNCF (décision de user_01 du 08/12/2026)

Le 08/12, le site des clés SNCF est toujours en panne. user_01 choisit « Les deux » : développer un repli sans clé et surveiller le site des clés.

| Élément | Choix |
| --- | --- |
| Fournisseur | Paramètres admin → « Fournisseur trains » : **Open data SNCF (sans clé)**, par défaut, ou API SNCF (api.sncf.com, clé). La clé devient facultative. |
| Horaires théoriques | Fichier `data/horaires-sncf.json` publié avec l'application, préparé par `scripts/horaires-sncf.mjs` à partir du GTFS ouvert SNCF (`Export_OpenData_SNCF_GTFS_NewTripId.zip`, 5,6 Mo, sans clé). Trains directs seulement (I-04), TER, TGV, Intercités, OUIGO ; autocars exclus ; 8 jours. Relations dans `data/relations-sncf.json` (les 2 sens Saint-Nazaire ↔ Nantes). |
| Mise à jour | Workflow GitHub `ci-pages.yml` : chaque nuit à 02:30 UTC et à chaque publication. Si le téléchargement échoue, le fichier déjà publié est repris ; l'app affiche « fichier trop ancien » quand le jour demandé n'y figure plus. |
| Temps réel | Flux GTFS-RT SNCF `https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates` (≈ 1,2 Mo, sans clé, aucun paramètre envoyé), lu par un décodeur maison (`gtfsrt.js`), une fois pour les 2 sens. Lien avec les horaires par l'identifiant de trajet (`trip_id`), identique dans les deux fichiers (vérifié le 08/12). |
| Flux en panne | Horaires théoriques affichés avec l'avertissement « Retards indisponibles » ; le verdict pluie n'est jamais bloqué. |

Format du GTFS SNCF relevé le 08/12 sur le PC de user_01 (dossier « Etude SNCF ») : pas de `calendar.txt`, jours de circulation dans `calendar_dates.txt` ; arrêts `StopPoint:OCE<mode>-<code UIC>` ; numéro du train dans `trip_headsign` ; heures au-delà de 24:00 pour les trains après minuit ; 27 trains directs Saint-Nazaire → Nantes le 08/12.

Nouvelles interprétations, **validées par user_01 le 08/12/2026** :

| N° | Sujet | Interprétation |
| --- | --- | --- |
| I-13 | Heure réelle | Le flux donne une heure réelle ou un retard pour chaque gare ; si la gare de départ ou d'arrivée n'y figure pas, son heure théorique est gardée. |
| I-14 | Train absent du flux | Aujourd'hui, un train absent du flux est « à l'heure » (le flux ne liste que les trains suivis). Pour demain, il est « horaire théorique ». |
| I-15 | Train supprimé | Trajet annulé ou supprimé dans le flux, ou arrêt de départ ou d'arrivée supprimé : « supprimé ». |

Preuves : U `v2-opendata.test.mjs` (décodage du flux, fusion, erreurs), U `v2-horaires-script.test.mjs` (lecture du zip et du GTFS, trains directs, autocars exclus, jours de circulation, reprise du fichier publié), U « Open data (sans clé, fournisseur par défaut) » dans `v2-trajet-service.test.mjs`, F « Open data sans clé (par défaut) » dans `v2-trains.test.mjs` ; capture v2-06.

Tests sur les vraies données ouvertes (`npm run test:opendata`, Internet requis, lancés dans GitHub Actions à chaque PR, étape non bloquante) :

| Test | Contrôle |
| --- | --- |
| O-01 | Le script de la nuit télécharge le vrai GTFS SNCF et produit, pour les 8 jours, les trains directs Saint-Nazaire ↔ Nantes (au moins 10 par jour de semaine, trajets de moins de 1 h 30, numéros et identifiants au bon format) ; liste affichée dans la sortie |
| O-02 | Le vrai flux temps réel se décode, date de moins d'une heure, et ses identifiants de trajet ont le format des horaires ; fusion avec les trains du jour |

État au 08/12/2026 (GitHub Actions, PR 5) : **O-01 et O-02 réussis**. Le script lit le vrai fichier en 2,6 s : 27 trains directs Saint-Nazaire → Nantes le 08/12 et 29 le 14/12, 9 trains Nantes → Saint-Nazaire entre 16h et 20h le 08/12, exactement la liste relevée à la main dans l'étude du 08/12. Flux temps réel : 1 092 Ko, 1 619 trajets, émis 1 min avant ; 4 des 27 trains du jour y figuraient à 08:51.

## 8 quinquies. Corrections de la recette v2 (Rec_A, 08/12/2026)

| Anomalie | Correction | Preuve |
| --- | --- | --- |
| ANO-V2-01 (majeure) : flux temps réel ancien utilisé sans contrôle, trains absents annoncés « à l'heure » | Flux émis il y a plus de 15 min traité comme en panne : horaires théoriques et « Retards indisponibles (flux du HH:MM, trop ancien) » | U « Téléchargements open data » ; recette REC-V2-F04 |
| ANO-V2-02 (majeure) : GitHub désactive la tâche de nuit d'un dépôt public après 60 jours sans activité | Chaque nuit, le workflow se réactive lui-même (`PUT …/actions/workflows/ci-pages.yml/enable`, permission `actions: write`, méthode « keepalive » courante, effet vérifiable seulement au bout de 60 jours) ; filet de sécurité : Paramètres admin → Trains affiche la date du fichier des horaires et une alerte au-delà de 2 jours | F « EXG-25 » (date affichée) ; recette REC-V2-T01 |
| ANO-V2-03 (mineure) : le soir après le dernier train, « Aucun train direct trouvé » | « Plus de train direct après HH:MM entre Nantes et Saint-Nazaire » ; le matin, « Pas de train direct entre … pour ce matin » | F « Open data sans clé » ; recette REC-V2-F05 |
| ANO-V2-04 (mineure) : gare non préparée acceptée sans avertir | En open data, Mon trajet vérifie les 2 sens dans le fichier des horaires dès le choix des gares et avertit (gare à changer, ou à ajouter dans `data/relations-sncf.json`, ou API avec clé) | F « EXG-17 à EXG-19 » (Chantenay) ; recette REC-V2-F06 |
| ANO-V2-05 (mineure) : « API SNCF injoignable » affiché en open data | Le texte « API SNCF » n'est utilisé qu'avec le fournisseur API SNCF ; en open data, le message dit quel fichier ou flux manque | F « Open data sans clé » (hors réseau) |
| ANO-V2-07 (doc) | ENF-03 et titre de la section 9 corrigés | Ce cahier |

ANO-V2-06 (volume du flux temps réel, ≈ 0,8 Mo par actualisation) : user_01 a répondu « oui » le 08/12 à P-V2-1 (limiter le téléchargement). Règle appliquée, **validée par user_01 le 08/12/2026** (« Valider et publier ») :

| N° | Sujet | Interprétation |
| --- | --- | --- |
| I-16 | Quand le flux temps réel est téléchargé | **Aujourd'hui** : seulement de 3 h avant le départ théorique d'un train affiché jusqu'à 1 h après son arrivée théorique ; en dehors, horaires théoriques (« horaire théorique »), sans message d'erreur. **Demain** : à l'ouverture de l'onglet « Demain » (choix de user_01), pour voir les suppressions déjà annoncées (grève, travaux). Au plus un téléchargement toutes les 2 min (RG-16). Pour un trajet 08:00 / 17:30, cela fait environ 2 plages de 4 à 5 h par jour au lieu de toute la journée. |

Preuve : U « P-V2-1 / I-16 » (`v2-opendata.test.mjs`) ; recette REC-V2-F02 (suppression annoncée la veille) toujours réussie.

## 8 sexies. Lot v2.1 : choix manuel des trains et optimisations (SDB v2 v1.7, validée par user_01 le 08/12/2026)

| Exigence | Réalisation | Preuve |
| --- | --- | --- |
| EXG-28 choisir son train du matin et du soir (facultatif) | Mon trajet, section Train : liste des trains directs du prochain jour de travail (« HH:MM → HH:MM · TER n° »), première option « Choix automatique », bouton « Choix automatique » pour annuler. Seule l'heure de départ théorique est enregistrée (`train.morningPick`, `train.eveningPick`) | F « EXG-28 / EXG-29 / RG-20 » ; capture v2-07 |
| EXG-29 / RG-20 appliquer chaque jour le train choisi | Train dont le départ théorique est à 15 min près de l'heure choisie (le plus proche, à égalité le plus tôt), puis le train direct suivant (secours). Sinon RG-12 / RG-13 et « Aucun train proche de HH:MM ce jour : choix automatique ». « Correspondance compromise » : matin, arrivée après la limite (retard compris) ; soir, départ avant la limite. Même règle pour « Demain » | U `selectPicked`, `trainState` (`v2-trains`), U « EXG-28 / EXG-29 / RG-20 » (`v2-trajet-service`) ; F ; capture v2-08 |
| RG-07 / O-1 météo | Prévision de moins de 15 min réutilisée (ouverture, Actualiser, onglet Demain, notification) ; horloge revenue en arrière = nouvel appel | U « RG-07 / O-1 » |
| O-3 | Section Train sortie de `trip.js` dans `app/js/ui/screens/trip-train.js` (`trip.js` : 448 → 335 lignes) | Tests F « Mon trajet » inchangés et réussis |
| O-4 | Liste hors-ligne du service worker générée par `scripts/sw-shell.mjs` à la publication ; contrôle `--check` dans les tests GitHub. Le nouveau module `trip-train.js` y a été ajouté par le script | U `v2-sw-shell.test.mjs` |
| O-5 | Fournisseur API SNCF gelé : pas de choix manuel dans ce mode (champs masqués, choix enregistré ignoré) | U « … API gelée (O-5) » |
| EXG-30 / O-6 | Déjà fait (ANO-V2-04, v2.0.6) | F « EXG-17 à EXG-19 » |

Hors lot : voie de départ (RG-21) abandonnée par user_01 le 08/12 (flux SIRI Lite de 17 à 25 Mo par lecture, voie renseignée pour environ 1 TER sur 2) ; O-2 sans objet ; O-7 reporté.

Tests de Rec_A adaptés (`tests/recette/recette-v2.test.mjs`) : REC-V2-F06 lit aussi `trip-train.js` (O-3) ; REC-V2-T02 attend la version 2.1.1 (après ANO-V21-01).

### Correction de la recette du lot v2.1 : ANO-V21-01 (Rec_A, correction acceptée par user_01 le 08/12/2026)

Constat : dans Mon trajet, on pouvait choisir un train incompatible avec ses horaires (matin : arrivée après la limite RG-11 ; soir : départ avant la limite) sans en être prévenu avant l'accueil.

| Correction | Preuve |
| --- | --- |
| Listes « Mon train du matin / du soir » : les trains incompatibles portent « ⚠ arrive après HH:MM » (matin) ou « ⚠ part avant HH:MM » (soir), d'après les horaires théoriques du prochain jour de travail. Fonction `pickConflict` (`trains.js`) | U « ANO-V21-01 » (`v2-trains`) ; F « EXG-28 / EXG-29 / RG-20 » |
| Les marques suivent sans enregistrer les changements faits sur le même écran : horaires du matin et du soir, marge, mode, vitesse manuelle, A, B et points de passage (durée du trajet pour la limite du soir). Le train choisi reste sélectionné | F (08:10 → plus de ⚠ ; marge 20 → limite 07:50 ; à pied → ⚠ du soir) |
| Le libellé étant coupé dans la liste fermée sur le S21, l'avertissement du train choisi est repris sous la liste (« ⚠ Ce train arrive après 07:55 : correspondance compromise. ») | F ; capture v2-07 |
| Enregistrement non bloquant : « Trajet enregistré. » puis un avertissement par train incompatible ; l'écran reste ouvert pour corriger (pas de retour automatique à l'accueil dans ce cas) | F (2 avertissements, page restée sur Mon trajet) |

Limite inconnue (A ou B absent, vitesse invalide, horaires non chargés hors ligne) : aucune marque, comme avant. Version passée en 2.1.1 (service worker compris, pour que le téléphone reçoive la correction).

## 8 septies. Lot v2.2 : ergonomie de l'accueil (SDB v2 v1.8, EDB v2 v1.5, validées par user_01 le 08/12/2026)

| Exigence | Réalisation | Preuve |
| --- | --- | --- |
| Accueil v2.2 : pas de titre « Verdict du jour / de demain » | Les onglets « Aujourd’hui · lun 07/12 » et « Demain · mar 08/12 » restent seuls. Quand il n'y a pas d'onglet Demain (lendemain non travaillé, RG-15), le jour affiché sert de titre (« Aujourd’hui · ven 27/11 ») pour garder la date visible : interprétation **I-17**, validée par user_01 le 08/12/2026 avec le lot | F « EXG-31 / EXG-32 (v2.2) », « RG-15 … Demain » ; recette REC-F09 adaptée |
| EXG-31 pluie : un seul message | Une phrase en grand, dans la couleur du niveau (vert, orange, rouge, contrastes ≥ 4,5 dans les deux thèmes) : « Pas besoin de vêtements de pluie », « Vêtements de pluie conseillés », « Prenez vos vêtements de pluie » (+ « demain » dans l'onglet Demain), puis « Risque de pluie max : N % » plus petit. Plus de libellé « Vêtements de pluie » ni de niveau seul | F « EXG-31 / EXG-32 (v2.2) », « EXG-15 contraste » ; captures v22-telephone-1 et 3 |
| EXG-32 gants lisibles | Ligne à part « 🧤 Gants hiver · min 6 °C », taille 1,15 rem (risque : 1,05 rem) ; « Mis à jour à HH:MM » en petit en bas de la carte | F (tailles mesurées dans le navigateur) |
| EXG-33 trains | Lignes « Arrivée en gare au plus tard à… » et « Départ de la gare à partir de… » retirées, ainsi que le rappel « Votre train choisi… » (ce n'est pas un message d'exception). Restent : titre, gares, les 2 trains, « Selon SNCF, mis à jour à HH:MM » et les messages d'exception (aucun train avant la limite, plus de train, aucun train proche de l'heure choisie, erreurs) | F « EXG-20 à EXG-22 », « EXG-28 / EXG-29 / RG-20 » ; capture v22-telephone-2 |

Le texte de la notification de 7h30 (RG-17) ne change pas. Version 2.2.0. Tests de Rec_A adaptés : REC-F09 (titre = jour affiché), REC-V2-T02 et REC-V21-T02 (version 2.2.0).

**Nom de l'application** (demande de user_01 du 08/12/2026, 21h07) : « Pluie Trajet » devient « Les Roues au sec » (bandeau, titre de l'onglet, manifeste d'installation, Préférences, README). Le préfixe technique du cache hors-ligne (`pluie-trajet-`) est gardé pour que les anciens caches soient bien nettoyés. Preuve : F « v2.2 nom de l'application ». Logo : user_01 a choisi le 08/12 à 21h15 le logo D « Vélo à l'abri » (jaune et noir, trait de pinceau ; inspiré des couleurs d'un modèle fourni par user_01, sans reprendre ce modèle, marque déposée). Intégré à gauche du nom dans le bandeau (`app/img/logo-sombre.svg` en thème sombre, `logo-clair.svg` en thème clair), comme icône de l'onglet et dans les icônes d'installation (`app/icons/*.png`, régénérées). Preuve : même test F (logo chargé malgré la CSP, bonne version selon le thème).

**Charte graphique** (demande de user_01 du 08/12/2026, 21h30, logo validé) : [charte-graphique.md](charte-graphique.md). Couleur d'accent bleue remplacée par les couleurs du logo : jaune `#e6e13a` sur fond sombre, encre `#222021` (texte jaune) sur fond clair ; tracé de la carte en noir, points de passage jaunes. Couleurs des niveaux de pluie inchangées. Preuve : F « EXG-15 » étendu au menu actif et au bouton Actualiser (contraste ≥ 4,5 dans les deux thèmes) ; captures v22-telephone-4 (Mon trajet) et v22-telephone-5 (thème clair).

Captures au format téléphone (écran visible du S21, sans défilement, densité ×2, données simulées) : `docs/captures/v22-telephone-1-accueil.png`, `v22-telephone-2-trains-soir.png`, `v22-telephone-3-demain.png`, produites par le test F « v2.2 captures écran téléphone pour validation ».

## 9. Vérifications à faire sur le Samsung S21 Ultra (recette, sans clé ; avec la clé quand elle sera disponible)

1. Mettre à jour l'application (rouvrir l'app installée) : la v2 s'affiche, trajet et réglages v1 conservés (ENF-11).
2. Sans clé (fournisseur Open data SNCF par défaut) : trains du matin et du soir affichés, retards cohérents avec SNCF Connect. Avec la clé, quand elle sera disponible : Paramètres admin → Trains, choisir « API SNCF », coller la clé, « Tester la clé » → « Clé valide » en moins de 10 s (EXG-25).
3. Mon trajet : activer le train, gare de départ Saint-Nazaire, vérifier la gare d'arrivée proposée, enregistrer.
4. Accueil un jour travaillé : blocs « Train du matin » et « Train du soir » cohérents avec SNCF Connect (horaires, retards) en moins de 4 s en 4G (EXG-20, EXG-21, ENF-04).
5. Un soir précédant un jour travaillé : onglet « Demain » (EXG-23).
6. Notification de 7h30 : ligne train présente (EXG-11, RG-17).
7. Tests D02 à D13 de la v1, repris dans la recette v2.

## 10. Captures d'écran (viewport S21 Ultra)

Générées par les tests fonctionnels dans `docs/captures/` : `v2-01-parametres-trains`, `v2-02-mon-trajet-train-points`, `v2-03-accueil-trains` (retard avec correspondance compromise, train supprimé), `v2-04-accueil-demain`, `v2-05-sans-train`, `v2-06-accueil-open-data` (sans clé, retard et train supprimé issus du flux temps réel), `v2-07-mon-trajet-trains-choisis`, `v2-08-accueil-trains-choisis`.

## 11. Reproduire les preuves

```bash
npm run test:unit      # 108 tests + couverture 100 % des règles de calcul
npm install --no-save playwright && npx playwright install chromium
npm run test:e2e       # 31 tests fonctionnels (API SNCF, open data, gares, météo, adresses simulées)
npm run test:recette   # 53 tests de recette (v1, v2 et v2.1, Rec_A)
TZ=Europe/Paris node scripts/horaires-sncf.mjs   # horaires sans clé (Internet requis), écrit app/data/horaires-sncf.json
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
| v2.0.4 | 08/12/2026 | Dev_A | Repli sans clé (open data SNCF) sur décision de user_01 : horaires préparés chaque nuit + flux temps réel ; interprétations I-13 à I-15 (section 8 quater) |
| v2.0.5 | 08/12/2026 | Dev_A | Interprétations I-13 à I-15 validées par user_01 |
| v2.0.6 | 08/12/2026 | Dev_A | Corrections de la recette v2 : ANO-V2-01 à 05 et 07 (section 8 quinquies) |
| v2.0.7 | 08/12/2026 | Dev_A | ANO-V2-06 : téléchargement du flux temps réel limité (P-V2-1 « oui » de user_01), interprétation I-16 |
| v2.0.8 | 08/12/2026 | Dev_A | I-16 validée par user_01 ; v2 publiée (PR 5 fusionnée, commit e011be7) |
| v2.1.0 | 08/12/2026 | Dev_A | Lot v2.1 (SDB v2 v1.7) : choix manuel des trains (EXG-28, EXG-29, RG-20), optimisations O-1, O-3, O-4, O-5 (section 8 sexies) |
| v2.1.1 | 08/12/2026 | Dev_A | Correction ANO-V21-01 (recette Rec_A du lot v2.1) : trains incompatibles marqués dans Mon trajet, avertissement non bloquant à l'enregistrement |
| v2.2.0 | 08/12/2026 | Dev_A | Lot v2.2 (SDB v2 v1.8) : ergonomie de l'accueil, EXG-31 à EXG-33, titre de verdict retiré, interprétation I-17 (section 8 septies) |
