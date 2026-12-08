# Application_01 · Cahier de recette v2.5

Version 2.5 du 08/12/2026 · Recetteur : Rec_A · Pilote : manager_A · Demandeur : user_01

Le cahier de recette de la v1 (v1.1) reste dans [cahier-de-recette-v1.md](cahier-de-recette-v1.md). Ses 21 cas automatisés sont rejoués à chaque PR (non-régression).

## 1. Objet et périmètre

Recette de la v2.0.0 de « Pluie Trajet » (PR 5, branche `claude/project-thread-ysrfpq`, commit `b0ec2ac`) : trains Saint-Nazaire ↔ Nantes, vue « Demain », jusqu'à 5 points de passage. Sur décision de user_01 du 08/12/2026 (« Recette maintenant (sans clé) »), la recette porte sur le fournisseur par défaut **Open data SNCF (sans clé)** : horaires théoriques préparés chaque nuit par GitHub Actions à partir du GTFS SNCF, retards et suppressions lus dans le flux GTFS-RT `proxy.transport.data.gouv.fr`. Les tests avec la clé SNCF (R-01 à R-06) sont **reportés**, pas en échec (section 7).

Cinq angles, comme en v1 : technique, sécurité (CSP élargie, ANO-02 clos option A), fonctionnel, métier, critique.

Référentiels :

| Document | Version |
| --- | --- |
| EDB v2 | v1.2 (documents/Application_01_EDB_v2_v1.2.docx) |
| SDB v2 | v1.4 (documents/Application_01_SDB_v2_v1.4.docx) : EXG-17 à EXG-27, RG-10 à RG-19, ENF-03 avec proxy.transport.data.gouv.fr |
| Cahier de développement | v2.0.5 (docs/cahier-de-dev.md), interprétations I-01 à I-15 validées par user_01 (I-04 : trains directs seulement) |

## 2. Environnement de recette

| Élément | Valeur |
| --- | --- |
| Environnement de dev | Node 22, Chromium (Playwright 1.63), écran S21 Ultra simulé 384 × 854, fr-FR, Europe/Paris ; horloge figée par test |
| Données SNCF simulées | Horaires et flux temps réel au format réel (relevé le 08/12) ; horaires RÉELS du mardi 08/12 recopiés dans les cas REC-V2-F01 et suivants |
| Données SNCF réelles | Via GitHub Actions (l'environnement cloud de recette n'a pas accès à Internet) : run du 08/12/2026 vers 14:45 (heure de Paris), PR 6, étape `npm run test:opendata` |
| Mise en ligne | La v2 n'est pas encore publiée : GitHub Pages ne publie que `main` (v1.0.1 en ligne). Les tests sur le téléphone attendent la fusion de la PR 5 |

Rejouer la recette : `npm run test:unit`, `npm run test:e2e`, `npm run test:recette` (35 cas : 21 v1 + 14 v2, constats affichés en fin d'exécution), `npm run test:opendata` (Internet requis).

## 3. Synthèse et avis

| Indicateur | Résultat |
| --- | --- |
| Tests unitaires de Dev_A rejoués | 101 / 101 OK, couverture 100 % des règles de calcul et du script de la nuit (ENF-08) |
| Tests fonctionnels de Dev_A rejoués | 27 / 27 OK |
| Tests de recette v1 (non-régression) | 21 / 21 OK |
| Cas de recette v2 automatisés (Rec_A) | 14 simulés (REC-V2) + 5 sur données réelles (REC-O), tous exécutés |
| Tests réels de Dev_A sur l'open data (O-01, O-02) | 2 / 2 OK (GitHub Actions, 08/12) |
| Cas du cahier | 39 : 27 OK, 8 KO (dont 2 situations métier), 3 réserves, 1 rattaché à une anomalie |
| Anomalies v2 | 2 majeures, 3 mineures, 1 information, 1 de documentation |
| Reportés (clé SNCF) | R-01 à R-06 |
| Tests à faire sur le S21 Ultra | 12 de la v1 (D02 à D13) + 9 de la v2 (V01 à V09) |

**Mise à jour v2.1 (08/12/2026) : Dev_A a corrigé ANO-V2-01 à 05 et 07 (commit 2a81d87, cahier de dev v2.0.6). Re-recette OK (section 10). Avis : recette technique, sécurité et fonctionnelle PRONONCÉE sur l'environnement de dev et les données ouvertes réelles ; ANO-V2-06 (volume du flux) corrigée en v2.2 sur décision de user_01 (P-V2-1 « oui »), règle I-16 à valider par user_01. La validation finale attend les tests sur le S21 Ultra (section 8), donc la fusion et la publication de la PR 5.**

Avis initial v2.0 : recette technique, sécurité et fonctionnelle prononcée AVEC RÉSERVES sur l'environnement de dev et sur les vraies données ouvertes SNCF.** Le cœur métier est juste : sur les horaires réels du 08/12, l'app choisit les bons trains (A à 09:00, marge 5 min → 08:10 → 08:48 puis 8912 en secours), le lien entre horaires de la nuit et flux temps réel fonctionne en vrai (6 trains du jour présents dans le flux, même identifiant, 0 écart), aucune donnée personnelle ni clé ne part vers les services trains, et la CSP n'ouvre que les domaines prévus. Deux anomalies majeures sont à corriger avant la mise en service, car elles feraient afficher des informations fausses sans prévenir : un flux temps réel figé est utilisé tel quel (ANO-V2-01, faux « à l'heure »), et la tâche de nuit qui prépare les horaires s'arrêtera d'elle-même au bout de 60 jours sans activité sur le dépôt (ANO-V2-02, trains indisponibles 8 jours plus tard). La validation finale attend les tests sur le S21 Ultra (section 8), donc la fusion et la publication de la PR 5.

## 4. Cas de tests

Statuts : OK conforme · KO anomalie · RÉS réserve (conforme mais gênant, ou à confirmer sur le téléphone) · REP reporté.

### 4.1 Technique

| ID | Exigence | Scénario | Attendu | Résultat | Statut |
| --- | --- | --- | --- | --- | --- |
| REC-V2-T00 | ENF-08 | Rejouer unitaires, fonctionnels, recette v1 | Tout OK, couverture 100 % | 101 + 27 + 21 OK ; CI de la PR 5 verte (run 48060453472) | OK |
| REC-V2-T01 | EXG-27 | Tâche de nuit : planification, reprise du fichier publié si le GTFS est injoignable, publication depuis `main` seulement | Horaires toujours disponibles | Planification 02:30 UTC et reprise OK ; aucune protection contre la désactivation automatique de GitHub après 60 jours sans activité | KO (ANO-V2-02) |
| REC-V2-T02 | ENF-11, EXG-12 | Service worker : horaires « réseau d'abord » avec copie hors-ligne, nouveaux modules dans le cache, version 2.0.0 | Conforme | Conforme | OK |
| REC-O00 | EXG-27 | Script de la nuit sur le vrai GTFS + téléchargement du vrai flux | Horaires 8 jours, flux décodé | 195 + 191 trains sur 8 jours en 2,5 s ; flux 802 Ko, 1 180 trajets, lu en 0,9 s | OK |
| REC-O01 | RG-19 | Fraîcheur du flux réel | Moins de 15 min | Émis 1 min avant | OK |
| REC-O02 | RG-19, I-13 | Arrêts du flux réel identifiés par `stop_id` | Plus de 99 % | 10 632 / 10 632 (100 %) | OK |
| REC-O03 | RG-19, I-14 | Lien horaires ↔ flux par `trip_id` : un train de la relation présent dans le flux sous un autre identifiant serait affiché « à l'heure » à tort | 0 écart | 6 trains du jour dans le flux (8922, 858070, 858020, 858072, 858011, 8921), tous reliés, gares de départ et d'arrivée trouvées ; 0 écart | OK |
| REC-O04 | ENF-04 | Volume téléchargé à chaque actualisation | Raisonnable en 4G | 0,78 Mo par actualisation, ≈ 100 Mo par mois pour 6 ouvertures par jour ouvré | RÉS (ANO-V2-06, information) |

### 4.2 Sécurité

| ID | Exigence | Scénario | Attendu | Résultat | Statut |
| --- | --- | --- | --- | --- | --- |
| REC-V2-S01 | ENF-09, ENF-10 | Fournisseur open data avec une clé SNCF enregistrée : relever toutes les requêtes trains | 2 requêtes sans paramètre, sans en-tête, clé jamais envoyée ni journalisée, aucune coordonnée | Exactement `data/horaires-sncf.json` puis le flux, `credentials: omit`, `no-referrer`, aucune clé dans les requêtes ni les journaux | OK |
| REC-V2-S02 | ENF-03 | Lire la CSP | `connect-src` limitée aux 7 sources prévues, aucun joker | `'self'`, Open-Meteo, API Adresse, Géoplateforme, api.sncf.com, data.sncf.com, proxy.transport.data.gouv.fr ; `script-src 'self'`, `object-src 'none'` | OK |
| REC-V2-S03 | Sécurité | Rechercher `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write` dans l'interface | Aucun | Aucun : tout texte passe par `textContent` | OK |
| REC-V2-S04 | Sécurité | Fichier des horaires piégé (numéro de train `<img src=x onerror=…>`) | Affiché comme du texte, pas de plantage | Chaîne conservée telle quelle, rendue en texte | OK |
| REC-V2-S05 | ENF-02 | ANO-02 : élévation de privilège par modification du stockage local (REC-S09 v1 rejoué) | Option A : risque accepté par écrit | Toujours possible, conforme à la décision du 06/12 (SDB v2, README) | OK (clos, option A) |
| REC-V2-S06 | ENF-10 | Clé SNCF masquée, jamais dans le dépôt, les URL, les journaux (tests de Dev_A rejoués) | Conforme | Conforme ; clé de test fictive seulement | OK |
| REC-V2-S07 | Chaîne de publication | Lecture du workflow : droits, origine des données publiées | Droits minimaux | `contents: read` ; `pages: write` seulement pour le job de publication ; GTFS téléchargé en HTTPS ; fichier publié sur le même site que l'app | OK |

### 4.3 Fonctionnel

| ID | Exigence | Scénario | Attendu | Résultat | Statut |
| --- | --- | --- | --- | --- | --- |
| REC-V2-F01 | RG-11, RG-12, RG-13 | Horaires réels du 08/12 ; A à 09:00, B à 18:00, marge 5 min | Matin : 858056 (08:10 → 08:48) puis 8912 (08:58) ; soir : 1er train partant après la limite calculée, puis le suivant | Conforme ; train absent du flux le jour même « à l'heure » (I-14) | OK |
| REC-V2-F02 | EXG-23, RG-19, I-15 | Vue « Demain » : suppression publiée la veille (grève) | « supprimé » ; les autres « horaire théorique » | Conforme | OK |
| REC-V2-F03 | RG-19 | Même train, autre jour de circulation dans le flux (retard de 30 min la veille) | Ignoré | Ignoré, « à l'heure » | OK |
| REC-V2-F04 | RG-19, I-14 | Flux temps réel figé (émis 3 h avant) | Avertissement « retards non à jour », horaires théoriques | Utilisé sans contrôle : tous les trains absents annoncés « à l'heure », aucun avertissement | KO (ANO-V2-01) |
| REC-V2-F05 | EXG-21 | Départ de B à 22:30 : plus de train après la limite | Message « plus de train direct après HH:MM » | « Aucun train direct trouvé entre Nantes et Saint-Nazaire » alors qu'il y en a 26 dans la journée | KO mineur (ANO-V2-03) |
| REC-V2-F06 | EXG-18, EXG-26 | Gare d'arrivée non préparée dans les horaires (ex. Chantenay) | Avertissement dès « Mon trajet » ; verdict pluie intact | Verdict intact ; mais aucun avertissement à l'enregistrement, l'erreur n'apparaît qu'à l'accueil | KO mineur (ANO-V2-04) |
| REC-V2-F07 | RG-17, EXG-22 | Notification : 1er train du matin en retard de 12 min | « Train 08:10 → 08:48, retard de 12 min » ; correspondance compromise | Conforme | OK |
| REC-V2-F08 | EXG-26, ENF-06 | Lecture de code : messages d'erreur en mode open data | Message propre à la source | Une panne réseau en open data affiche « API SNCF injoignable », texte prévu pour le fournisseur avec clé | KO mineur (ANO-V2-05) |
| REC-V2-F09 | EXG-27 | Flux temps réel en panne (HTTP 502), test 62 de Dev_A | Horaires théoriques + « Retards indisponibles » | Conforme | OK |
| REC-V2-F10 | EXG-24, RG-01, RG-02 | 5 points de passage, 6e refusé, ordre modifiable (tests de Dev_A) | Conforme | Conforme | OK |
| REC-V2-F11 | EXG-23, RG-15 | Onglet « Demain » le jeudi, absent le vendredi (tests de Dev_A) | Conforme | Conforme | OK |
| REC-V2-F12 | EXG-12, RG-16 | Hors réseau : derniers trains connus, « mis à jour à HH:MM » ; 1 appel / 2 min | Conforme | Conforme (tests de Dev_A) | OK |
| REC-V2-F13 | Ergonomie (8 bis) | Ordre de l'accueil : pluie, train du matin, train du soir, détail du trajet (capture v2-06) | Conforme à la demande du 06/12 | Conforme ; lisible sur 384 px | OK |

### 4.4 Métier (regard utilisateur)

| ID | Situation vécue | Constat | Statut |
| --- | --- | --- | --- |
| REC-V2-M01 | « J'ouvre l'app à 7 h, je pars de A à 9 h » | Pluie en haut, puis le train à prendre (08:10 → 08:48) et le secours (08:23 → 08:58) : la question est bien traitée | OK |
| REC-V2-M02 | « Grève annoncée pour demain » | La vue « Demain » montre les suppressions déjà publiées par la SNCF | OK |
| REC-V2-M03 | « Le site de la SNCF a un souci et ses données ne bougent plus » | L'app dit « à l'heure » sans rien signaler (ANO-V2-01) : c'est le pire cas, on se fie à une information fausse | KO |
| REC-V2-M04 | « Dans 3 mois, je n'ai rien changé au dépôt » | Les trains disparaissent avec « fichier trop ancien » (ANO-V2-02), sans que l'admin soit prévenu avant | KO |
| REC-V2-M05 | « J'ai un forfait 4G limité » | ≈ 100 Mo par mois pour le flux temps réel ; à connaître (ANO-V2-06) | RÉS |
| REC-V2-M06 | « Un train absent du flux est-il vraiment à l'heure ? » | Le 08/12 vers 14:45, le flux contenait aussi des trains à l'heure en circulation, tous reliés : I-14 tient sur l'échantillon. À confirmer sur 5 jours face à SNCF Connect (V05) | RÉS |

### 4.5 Revue critique (lecture du code)

| ID | Sujet | Constat | Statut |
| --- | --- | --- | --- |
| REC-V2-C01 | Décodeur protobuf maison (`gtfsrt.js`) | Robuste : entiers 64 bits exacts, longueur contrôlée, champs inconnus ignorés, flux tronqué refusé ; filtre des trajets utiles pour limiter la mémoire | OK |
| REC-V2-C02 | Heures après minuit et changement d'heure | Heures en minutes depuis minuit converties en heure locale du jour : identique à la règle GTFS sauf pendant l'heure du changement (nuit de dimanche), sans effet sur un trajet de semaine | OK |
| REC-V2-C03 | Contrôle du fichier des horaires | Les valeurs ne sont pas validées (heure non numérique → « NaN:NaN ») ; le fichier vient de notre propre tâche, risque faible | OK (information) |
| REC-V2-C04 | Documentation | Cahier de dev v2.0.5 : ENF-03 dit « api.sncf.com et data.sncf.com, rien d'autre » alors que la CSP (et la SDB v1.4) ajoutent proxy.transport.data.gouv.fr ; section 9 intitulée « avec la clé de user_01 » alors que la vérification se fait d'abord sans clé | KO doc (ANO-V2-07) |
| REC-V2-C05 | Documentation | Aucune date du fichier des horaires visible dans l'app (`generatedAt` présent mais non affiché) : l'admin ne peut pas voir que la nuit a échoué | Inclus dans ANO-V2-02 |

## 5. Anomalies

Gravité : Majeure (à corriger avant mise en service) · Mineure (à corriger, ne bloque pas) · Information.

| ID | Gravité | Description et reproduction | Correction proposée | Pour |
| --- | --- | --- | --- | --- |
| ANO-V2-01 | Majeure | Le flux temps réel n'est pas contrôlé en fraîcheur. Si le proxy sert un flux figé (cas REC-V2-F04 : émis 3 h avant), tous les trains qui n'y figurent pas sont annoncés « à l'heure » (I-14) et aucun avertissement n'apparaît. Un train supprimé depuis serait affiché à l'heure. | Dans `fetchOpenDataTrains`, si l'horodatage du flux a plus de 15 min, le traiter comme un flux en panne : horaires théoriques + « Retards indisponibles (flux du HH:MM) ». Ajouter le test. | Dev_A |
| ANO-V2-02 | Majeure | GitHub désactive automatiquement les tâches planifiées d'un dépôt public après 60 jours sans activité. Sans commit pendant 2 mois, les horaires ne sont plus préparés ; 8 jours plus tard l'accueil affiche « fichier des horaires SNCF trop ancien ». Rien ne prévient avant. Source : docs.github.com, « Disabling and enabling a workflow ». | (1) Dans le job de nuit, réactiver le workflow par l'API (`PUT /repos/{owner}/{repo}/actions/workflows/ci-pages.yml/enable`, droit `actions: write`), ce qui remet le compteur à zéro ; (2) afficher la date du fichier des horaires dans Paramètres admin → Trains, avec un avertissement s'il a plus de 2 jours. | Dev_A |
| ANO-V2-03 | Mineure | Le soir, si plus aucun train ne part après la limite, le message dit « Aucun train direct trouvé entre Nantes et Saint-Nazaire ». | « Plus de train direct après HH:MM (dernier à HH:MM) ». | Dev_A |
| ANO-V2-04 | Mineure | En open data, « Mon trajet » accepte une gare dont les horaires ne sont pas préparés (proposée par RG-10 si elle est la plus proche de A) ; l'erreur n'apparaît qu'à l'accueil. | Avertir à l'enregistrement : « horaires sans clé disponibles seulement pour Saint-Nazaire ↔ Nantes ». | Dev_A |
| ANO-V2-05 | Mineure | En open data, une panne réseau affiche « API SNCF injoignable ». | Texte selon le fournisseur (« Horaires SNCF injoignables »). | Dev_A |
| ANO-V2-06 | Information | Le flux temps réel pèse ≈ 0,8 Mo et est relu en entier à chaque actualisation (≈ 100 Mo/mois). | Option : ne télécharger le flux que pour « Aujourd'hui » et seulement dans les 3 h qui précèdent un train affiché. À arbitrer par user_01. | manager_A |
| ANO-V2-07 | Documentation | Cahier de dev v2.0.5 : ENF-03 et intitulé de la section 9 à mettre à jour (REC-V2-C04). | Mettre à jour le cahier. | Dev_A |


## 6. Points à arbitrer avec user_01 (par manager_A)

| ID | Question | Recommandation de Rec_A |
| --- | --- | --- |
| P-V2-1 | ANO-V2-06 : limiter le téléchargement du flux temps réel pour économiser les données mobiles ? | **Tranché le 08/12 : oui** (corrigé en v2.2) |
| P-V2-2 | Quand fusionner les PR 5 et 6 ? | **Tranché le 08/12 : après la limite du flux** (puis tests sur le S21) |

## 7. Tests reportés (clé SNCF)

Le site des clés SNCF est en panne depuis le 06/12. Sur décision de user_01 du 08/12, ces tests seront faits quand la clé sera obtenue (`SNCF_KEY=<clé> npm run test:sncf`, sur un poste avec Node.js et Internet). Ils ne comptent pas comme des échecs.

| ID | Contrôle | Statut |
| --- | --- | --- |
| R-01 | Liste des gares réelle : Saint-Nazaire 87481705, Nantes 87481002 | REP |
| R-02 | Clé invalide → « Clé refusée » | REP |
| R-03 | Clé de user_01 acceptée en moins de 10 s (EXG-25) | REP |
| R-04 | Identifiants `stop_area:SNCF:…` des 2 gares | REP |
| R-05 | Format réel de `/journeys`, trains directs, moins de 4 s | REP |
| R-06 | RG-12 / RG-13 sur les données réelles avec clé | REP |

## 8. Tests à faire par user_01 sur le Samsung S21 Ultra

Préalable : fusion de la PR 5 sur décision de user_01, publication automatique, puis rouvrir l'app installée. D01 (installation) a été fait le 27/11/2026.

### 8.1 Repris de la v1

| ID | Exigence | Action | Résultat attendu |
| --- | --- | --- | --- |
| D02 | EXG-02 | Se connecter avec « rester connecté », fermer l'app, redémarrer le téléphone, rouvrir | Pas de nouvelle saisie |
| D03 | EXG-02 | Se déconnecter, se reconnecter sans « rester connecté », fermer l'app, rouvrir | Identifiant et mot de passe redemandés |
| D04 | EXG-04 | Mon trajet : « Ma position » au domicile | Adresse proche du domicile, repère sur la carte |
| D05 | EXG-04 | Taper l'adresse du travail en 4G | Suggestions en moins de 2 s |
| D06 | EXG-04 | Toucher la carte pour placer B | Repère au bon endroit, libellé d'adresse |
| D07 | ENF-04 | En 4G, chronométrer de l'icône au verdict | Moins de 2 s |
| D08 | EXG-12 | Mode avion, ouvrir l'app | Verdict, trains connus et « mis à jour à HH:MM » |
| D09 | EXG-07 | Vitesse manuelle « 12,5 » au clavier Samsung | Accepté |
| D10 | EXG-11 | Notifications activées, app fermée jusqu'au lendemain d'un jour travaillé | Une notification entre 07:30 et le départ du soir, avec la ligne train |
| D11 | EXG-15, ENF-07 | Utilisation d'une main, dehors, thème sombre puis clair | Lisible et atteignable au pouce |
| D12 | Métier | 5 jours travaillés : verdict du matin face à la pluie subie | Verdict jugé fiable |
| D13 | ENF-09 | Chrome → Paramètres des sites → walle44.github.io | Seules Notifications et Position |

### 8.2 Nouveaux en v2

| ID | Exigence | Action | Résultat attendu |
| --- | --- | --- | --- |
| V01 | ENF-11 | Rouvrir l'app après publication | Version 2.0.0, trajet et réglages v1 conservés |
| V02 | EXG-17, EXG-18 | Mon trajet : activer le train, gare de départ Saint-Nazaire, vérifier la gare d'arrivée proposée, enregistrer | Nantes proposée (sinon noter laquelle : voir ANO-V2-04) |
| V03 | EXG-24 | Ajouter 2 points de passage par la carte, changer leur ordre | Tracé A → P1 → P2 → B, verdict recalculé |
| V04 | EXG-20, EXG-21, ENF-04 | Accueil un jour travaillé en 4G | Trains du matin et du soir en moins de 4 s, sans retarder le verdict |
| V05 | RG-14, RG-19 | 5 jours travaillés : comparer l'état affiché (à l'heure, retard, supprimé) à SNCF Connect au même moment | Identique ; noter tout écart |
| V06 | EXG-23 | Un soir précédant un jour travaillé | Onglet « Demain » avec trains « horaire théorique » |
| V07 | RG-17 | Notification du matin | Ligne « Train HH:MM → HH:MM, état » |
| V08 | EXG-26 | Mode avion puis Actualiser | Verdict affiché, trains « derniers connus », pas de plantage |
| V09 | EXG-25 | Paramètres admin → Trains | Fournisseur « Open data SNCF (sans clé) » par défaut, champ clé masqué |

## 9. Fichiers de la recette

| Fichier | Contenu |
| --- | --- |
| `tests/recette/recette.test.mjs` | 21 cas v1 (non-régression) |
| `tests/recette/recette-v2.test.mjs` | 16 cas REC-V2 (simulés, horaires réels du 08/12), lancés par `npm run test:recette` |
| `tests/opendata-reel/recette-opendata-reel.test.mjs` | REC-O00 à REC-O04 sur les vraies données ouvertes, lancés par `npm run test:opendata` (CI, non bloquant) |
| `docs/cahier-de-recette.md` | Ce document ; v1 dans `docs/cahier-de-recette-v1.md` |

Les tests sont dans la PR 6 (branche `claude/project-thread-mr3mri`, à fusionner dans la branche de la PR 5).

## 10. Re-recette des corrections (08/12/2026)

Branche de la PR 5 au commit `2a81d87` fusionnée dans la PR 6 (commit `19f3054`). Les constats de `recette-v2.test.mjs` sont devenus des tests de non-régression (15 cas : un cas REC-V2-F08 ajouté pour ANO-V2-05). Résultats : 101 tests unitaires (couverture 100 %), 27 fonctionnels, 36 de recette (21 v1 + 15 v2), tous OK, plus aucun constat ANO-V2.

| Anomalie | Vérification | Statut |
| --- | --- | --- |
| ANO-V2-01 | Flux émis 3 h avant : trains en « horaire théorique » et « Retards indisponibles (flux du 04:00, trop ancien) » ; limite 15 min | Corrigée |
| ANO-V2-02 | Étape « Keepalive » dans le job de nuit (`PUT …/actions/workflows/ci-pages.yml/enable`, `actions: write`, seulement sur la planification) ; Paramètres admin → Trains : « Horaires sans clé préparés le JJ/MM/AAAA à HH:MM », alerte au-delà de 2 jours (capture v2-01) | Corrigée ; à confirmer en vrai à la première nuit après fusion. Remarque : le keepalive ne s'exécute que si les tests de la nuit passent, mais l'alerte de l'admin couvre ce cas |
| ANO-V2-03 | Soir après le dernier train : « Plus de train direct après HH:MM entre Nantes et Saint-Nazaire » | Corrigée. Remarque mineure : le matin, « Pas de train direct … pour ce matin » s'affiche aussi dans l'onglet « Demain » (texte à généraliser à l'occasion) |
| ANO-V2-04 | Mon trajet en open data : avertissement immédiat si les 2 sens de la relation ne sont pas dans le fichier des horaires (`hasRelation`) | Corrigée |
| ANO-V2-05 | En open data, le message d'erreur d'origine s'affiche, jamais « API SNCF injoignable » | Corrigée |
| ANO-V2-06 | P-V2-1 « oui » (user_01, 08/12). Commit `eaff279`, cahier de dev v2.0.7, règle I-16 : aujourd'hui, flux lu seulement de 3 h avant le départ d'un train affiché à 1 h après son arrivée ; demain, lu à l'ouverture de l'onglet. REC-V2-F09 : flux lu à 07:00, pas à 12:00 (horaires théoriques, aucun message d'erreur), lu pour « Demain » ; REC-V2-F02 (grève annoncée la veille) toujours OK. Tests : 102 unitaires, 27 fonctionnels, 37 de recette | Corrigée (I-16 à valider par user_01) |
| ANO-V2-07 | Cahier de dev v2.0.6 mis à jour | Corrigée |

## 11. Recette du lot v2.1.0 (PR 8, 08/12/2026)

Validation de l'étape 2 du lot v2.1.0 par user_01 le 08/12/2026 (« oui, validé »). Périmètre : choix manuel des trains (EXG-28, EXG-29, RG-20), météo gardée 15 min (O-1), découpage de Mon trajet (O-3), liste hors-ligne générée (O-4), fournisseur API SNCF gelé (O-5). Références : SDB v2 v1.7, EDB v2 v1.4, cahier de dev v2.1.0. PR 8, commit `a46b278`.

**Avis : recette prononcée** sur l'environnement de dev, avec une remarque d'ergonomie (ANO-V21-01, mineure). Tests rejoués : 107 unitaires (couverture 100 %), 28 fonctionnels, 52 de recette (21 v1 + 16 v2 + 15 v2.1), liste hors-ligne à jour.

Les 2 assertions de recette modifiées par Dev_A sont justifiées : REC-V2-F06 lit aussi `trip-train.js` (la section Train y a été déplacée par O-3), REC-V2-T02 attend la version 2.1.0. De son côté, Rec_A a mis à jour REC-F09 (v1) : son constat ANO-09 n'avait plus lieu d'être depuis la vue « Demain » (le vendredi soir, pas d'onglet « Demain » car le samedi n'est pas travaillé, RG-15).

| ID | Exigence | Scénario | Résultat | Statut |
| --- | --- | --- | --- | --- |
| REC-V21-F01 | RG-20 | Exemple de la SDB (07:40 → 07:31 puis 07:52), égalité d'écart → le plus tôt, bornes 15 et 16 min, dernier train sans secours | Conforme | OK |
| REC-V21-F02 | EXG-29 | Horaires réels du 08/12, train du matin choisi 07:34 | 858006 puis 858056 (secours) ; soir en automatique | OK |
| REC-V21-F03 | RG-20, RG-14 | Train choisi 08:36 qui arrive à 09:26, limite 08:55 | « correspondance compromise » sans retard | OK |
| REC-V21-F04 | RG-20, RG-14 | Train du soir choisi 17:34, avant la limite | « correspondance compromise » ; secours jamais signalé | OK |
| REC-V21-F05 | EXG-29 | Choix 11:30, aucun train à 15 min près | Choix automatique (858056, 8912) + « Aucun train proche de 11:30 ce jour » | OK |
| REC-V21-F06 | RG-20, I-15 | Train choisi supprimé dans le flux | « supprimé », secours affiché | OK |
| REC-V21-F07 | RG-17 | Notification avec un train choisi | « Train 07:34 → 08:24, à l'heure » | OK |
| REC-V21-F08 | EXG-23, EXG-29 | Onglet « Demain » | Le choix s'applique au lendemain | OK |
| REC-V21-F09 | RG-16 | Changer de train choisi dans les 2 min | Nouveau train affiché tout de suite (cache invalidé) | OK |
| REC-V21-F10 | EXG-28 | Valeurs invalides (`7h34`, `25:00`, texte piégé, nombre) | Refusées | OK |
| REC-V21-F11 | O-5 | Fournisseur API SNCF avec un choix enregistré | Choix ignoré, sélection automatique | OK |
| REC-V21-F12 | RG-07 (O-1) | Aujourd'hui, Actualiser à +14 min, Demain ; puis +15 min ; trajet modifié ; horloge reculée | 1 appel en 15 min, relu à 15 min, relu si le trajet change ou l'horloge recule | OK |
| REC-V21-T01 | O-4 | Liste hors-ligne générée | Tous les fichiers de l'app (dont `trip-train.js`), ni données, ni licences, ni `sw.js` ; contrôle `--check` en CI | OK |
| REC-V21-T02 | ENF-11 | Version | 2.1.1 dans `package.json`, `sw.js`, `APP_VERSION` (après ANO-V21-01) | OK |
| REC-V21-S01 | ENF-09 | Requêtes avec 2 trains choisis | Toujours 2 requêtes sans paramètre (le choix reste sur le téléphone) | OK |
| REC-V21-M01 | Métier (captures v2-07, v2-08) | Mon trajet : liste des trains du prochain jour de travail « 07:15 → 07:58 · TER 858105 » ; Accueil : « Votre train choisi (départ vers 07:15) » | Clair. Mais la liste propose sans distinction des trains incompatibles avec mes horaires (arrivée après la limite du matin, départ avant la limite du soir) : on ne le découvre qu'à l'accueil, en orange | RÉS (ANO-V21-01, corrigée en 2.1.1) |

| ID | Gravité | Description | Correction proposée | Pour |
| --- | --- | --- | --- | --- |
| ANO-V21-01 | Mineure (ergonomie) | Dans Mon trajet, un train choisi incompatible avec la limite (ex. 07:15 → 07:58 pour une limite de 07:55, ou 17:05 pour une limite de 17:57) est accepté sans avertissement ; l'accueil l'affiche ensuite « correspondance compromise » tous les jours | Marquer ces trains dans la liste (« ⚠ arrive après 07:55 », « ⚠ part avant 17:57 ») et avertir à l'enregistrement, sans bloquer (le choix reste celui de user_01) | Dev_A, si user_01 le souhaite |

Nouveaux tests sur le S21 Ultra (après publication) : V10 — Mon trajet, choisir un train du matin et du soir, enregistrer, vérifier l'accueil (« Votre train choisi ») ; V11 — revenir en « Choix automatique ».

**Re-recette d'ANO-V21-01 (08/12/2026, v2.1.1)** : correction acceptée par user_01 le 08/12 (« ok pour la correction proposée »), faite par Dev_A (commit `4250a75`, cahier de dev v2.1.1). Les listes « Mon train du matin / du soir » marquent les trains incompatibles (« ⚠ arrive après 07:55 », « ⚠ part avant 17:57 »), le texte est repris en entier sous la liste (le libellé est coupé sur 384 px, capture v2-07), la limite suit en direct horaires, marge, mode, vitesse et points ; l'enregistrement avertit sans bloquer. REC-V21-F13 : bornes conformes (arrivée ou départ pile à la limite = compatible, comme RG-12 / RG-13). Tests : 108 unitaires (100 %), 28 fonctionnels, 53 de recette, liste hors-ligne à jour. **ANO-V21-01 corrigée ; recette du lot v2.1.1 prononcée.**

Fichier : `tests/recette/recette-v21.test.mjs` (16 cas), lancé par `npm run test:recette`.

## 12. Recette du lot v2.2.0 (PR 10, 08/12/2026)

Lot validé par user_01 le 08/12/2026 (« ok pour validation »). Périmètre : accueil allégé (EXG-31, EXG-32, EXG-33, interprétation I-17), nom « Les Roues au sec », logo D jaune et noir, charte graphique v1.0 (accent jaune #e6e13a en thème sombre, encre #222021 en thème clair). Références : SDB v2 v1.8, cahier de dev v2.2.0, charte graphique v1.0. PR 10, commit `d2d84f8`.

**Avis : recette prononcée** sur l'environnement de dev, sans anomalie bloquante ; 2 remarques mineures à vérifier sur le téléphone. Tests rejoués : 108 unitaires (couverture 100 %), 31 fonctionnels, 60 de recette (53 + 7 nouveaux), liste hors-ligne à jour.

Les 3 tests de recette adaptés par Dev_A sont justifiés : REC-F09 attend le jour en titre (« Aujourd'hui · ven 27/11 », I-17 validée), REC-V2-T02 et REC-V21-T02 attendent la version 2.2.0.

| ID | Exigence | Scénario | Résultat | Statut |
| --- | --- | --- | --- | --- |
| REC-V22-F01 | EXG-31 | Phrases de l'accueil | Une seule phrase par niveau, « demain » dans l'onglet Demain ; plus de libellé « Vêtements de pluie » ni de niveau seul ; risque en dessous | OK |
| REC-V22-F02 | EXG-32 | Tailles mesurées dans la feuille de style | Gants 1,15 rem ≥ risque 1,05 rem, sur une ligne à part ; mise à jour 0,85 rem en bas | OK |
| REC-V22-F03 | EXG-33 | Blocs trains | Plus de ligne de limite ni de rappel du train choisi ; les messages d'exception restent (aucun train proche, plus de train, aucun train avant la limite, erreurs) ; « correspondance compromise » toujours signalée par le badge (capture v22-telephone-1) | OK |
| REC-V22-F04 | I-17 | Titre de l'accueil | « Verdict du jour » retiré ; sans onglet Demain, le jour sert de titre | OK |
| REC-V22-A01 | EXG-15, accessibilité | Contrastes calculés depuis la feuille de style, thèmes sombre et clair | Phrase pluie 6,9 à 8,3 ; texte de la carte ≥ 8 ; boutons et onglets jaune / encre 11,7 ; menu actif ≥ 10,6 (seuil 4,5) | OK |
| REC-V22-S01 | Sécurité | Logos SVG | Ni script, ni lien, ni ressource externe ; servis par le site, dans la liste hors-ligne ; CSP inchangée ; logo décoratif (`alt=""`), le nom est lu dans le titre | OK |
| REC-V22-T01 | Nom | Manifeste, titre, bandeau, Préférences | « Les Roues au sec » partout, plus aucun « Pluie Trajet » ; version 2.2.0 | OK |
| REC-V22-M01 | Métier (captures v22-telephone-1 à 5) | Lecture de l'accueil sur le téléphone | La réponse se lit d'un coup d'œil : la phrase pluie en couleur, puis les gants, puis les trains. Plus lisible qu'en v2.1 | OK |
| REC-V22-M02 | Métier | Nom sous l'icône du téléphone | « Les Roues au sec » fait 16 caractères : le lanceur Samsung peut le couper (« Les Roues au… ») | RÉS (à vérifier, V12) |
| REC-V22-M03 | Métier | Thème clair (capture v22-telephone-5) | Le logo garde ses roues jaunes sur fond blanc : peu contrasté, mais décoratif, le nom écrit à côté reste lisible | RÉS (information) |

Remarque reprise de la v2.1 (non bloquante) : le matin, « Pas de train direct entre … pour ce matin » s'affiche aussi dans l'onglet « Demain ».

Nouveaux tests sur le S21 Ultra (après publication) : V12 — nom complet sous l'icône après réinstallation ou mise à jour de l'icône ; V13 — accueil en plein jour, thème sombre puis clair : phrase pluie, gants et trains lisibles d'un coup d'œil.

Fichier : `tests/recette/recette-v22.test.mjs` (7 cas), lancé par `npm run test:recette`.

## 13. Historique

| Version | Date | Auteur | Changement |
| --- | --- | --- | --- |
| v1.0 | 26/11/2026 | Rec_A | Première recette v1 |
| v1.1 | 27/11/2026 | Rec_A | Re-recette des corrections v1.0.1 |
| v2.0 | 08/12/2026 | Rec_A | Recette v2.0.0 (PR 5) sur l'open data SNCF sans clé ; D02 à D13 repris ; R-01 à R-06 reportés |
| v2.1 | 08/12/2026 | Rec_A | Re-recette des corrections ANO-V2-01 à 05 et 07 (section 10) |
| v2.2 | 08/12/2026 | Rec_A | P-V2-1 et P-V2-2 tranchés ; re-recette d'ANO-V2-06 (I-16), cas REC-V2-F09 |
| v2.3 | 08/12/2026 | Rec_A | Recette du lot v2.1.0 (PR 8) : section 11 |
| v2.4 | 08/12/2026 | Rec_A | Re-recette d'ANO-V21-01 (v2.1.1), cas REC-V21-F13 |
| v2.5 | 08/12/2026 | Rec_A | Recette du lot v2.2.0 (PR 10) : section 12 |
