# Les Roues au sec · Charte graphique v1.0

Validée par user_01 le 08/12/2026 (logo D « Vélo à l'abri »). Appliquée dans l'application à partir de la version 2.2.0.

## 1. Logo

Un vélo dessiné au trait, roues jaunes, sous un toit qui fait glisser la pluie : les roues restent au sec.

| Version | Fichier | Usage |
| --- | --- | --- |
| Trait clair | `app/img/logo-sombre.svg` | Sur fond sombre (thème sombre, icône de l'app) |
| Trait noir | `app/img/logo-clair.svg` | Sur fond clair (thème clair, documents imprimés) |
| Icônes d'installation | `app/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png` | Écran d'accueil du téléphone (fond `#0f172a`) |

Règles :

- Dans le bandeau, le logo fait 38 px, à gauche du nom « Les Roues au sec ».
- Taille minimale : 24 px. En dessous, les gouttes ne se lisent plus.
- Laisser autour du logo une marge libre au moins égale à la hauteur d'une goutte.
- Ne pas déformer le logo, ne pas changer ses couleurs, ne pas lui ajouter d'effet (ombre, grain, contour).
- Le logo s'inspire des couleurs d'un modèle fourni par user_01, sans le reprendre, car ce modèle est une marque déposée.

## 2. Couleurs

| Rôle | Thème sombre | Thème clair | Variable CSS |
| --- | --- | --- | --- |
| Jaune du logo (accent) | `#e6e13a` : onglet choisi, bouton principal, menu actif | `#e6e13a` en texte sur fond noir | `--brand-yellow` |
| Encre du logo | `#222021` en texte sur fond jaune | `#222021` : onglet choisi, bouton principal, menu actif | `--brand-ink` |
| Trait clair du logo | `#f5f1e6` | (non utilisé) | `--brand-cream` |
| Fond | `#0f172a` | `#f8fafc` | `--bg` |
| Cartes | `#1e293b` | `#ffffff` | `--surface` |
| Texte | `#f1f5f9` | `#0f172a` | `--text` |

L'accent est jaune sur fond sombre et noir (avec du texte jaune) sur fond clair, parce que le jaune sur blanc n'est pas lisible (contraste 1,4).

Les **couleurs des niveaux de pluie** ne changent pas et ne servent qu'à ça : vert « Pas besoin », orange « Conseillés », rouge « Prenez vos vêtements de pluie ». La phrase pluie prend la couleur claire du niveau sur fond sombre, et sa couleur foncée sur fond clair.

Carte : le tracé A → B est en pointillés noirs, et les points de passage sont en jaune entouré de noir.

## 3. Lisibilité

Tous les textes ont un contraste d'au moins 4,5 dans les deux thèmes, vérifié par le test fonctionnel « EXG-15 » : texte, carte pluie, menu actif, boutons et tableaux.

## 4. Typographie

C'est la police système du téléphone (Roboto sur le S21), pour un chargement rapide hors ligne.

- Nom de l'application : 1,1 rem, gras.
- Phrase pluie : 1,6 rem, très gras.
- Gants : 1,15 rem.
- Risque de pluie : 1,05 rem.
- Mentions « Mis à jour » : 0,85 rem.

## 5. Ton

Phrases courtes et directes, au tutoiement implicite (« Prenez vos vêtements de pluie »), en français. Pas de jargon technique à l'écran.
