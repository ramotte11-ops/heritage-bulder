# Chef 13 — 13-B.07 · Traditions & repères culturels

Départ : `57def4d`. Aucune migration, aucune règle commerciale touchée. Les dix
identités culturelles restent au stade `pilot`, fermées aux familles.

## 1. Compositions

Vingt compositions : Intemporel Dark et Épure Light, cinq univers, Mobile et
Desktop, sur les canevas existants de la rubrique (941 × 1671 et 1670 × 942 ;
941 × 1672 et 1671 × 941).

`config/traditions-compositions/` ne contient que des données ;
`traditionsCompositionOf(identity)` les lie à l'identité confirmée avec le HERO ;
`assemble-memorial` les transmet au renderer de la collection ;
`traditions/cultural/` les habille. Un nouvel univers ajoute deux entrées au
registre, sans code.

Assets : `public/assets/traditions/{intemporel,epure}/cultures/<univers>/`.

## 2. Pictogrammes (arbitrage PO)

Le cintre, les enfants et les couvre-chefs des maquettes étaient des éléments de
démonstration : ils ne figurent dans aucun fichier et aucun type. Leur colonne et
son trait vertical sont supprimés avec eux.

Le rameau sur touche d'aquarelle, ornement de l'univers, est identique sur toutes
les cartes. Il flotte en haut à droite et le texte l'épouse : aucune colonne ne
lui est réservée.

## 3. Contenus

- Une carte par repère confirmé, dans l'ordre de la famille, titre facultatif :
  règles de la rubrique inchangées.
- La carte Intemporel est un parchemin découpé en neuf (`border-image`) : ses
  angles ne se déforment pas, sa hauteur suit le texte.
- Desktop : deux colonnes, la dernière carte impaire centrée.
- Un titre de rubrique plus large que l'espace entre les ornements (anglais)
  passe sur deux lignes, sans réduction.
- Jusqu'à 240 caractères : le texte entier, avec ses retours à la ligne. Au-delà :
  l'extrait et « Lire la suite » de 13-B.06 (`LifeStoryChapterText`), dans un
  feuillet au papier de l'univers (`compositionSheetDress`).
- Aucun plafond de saisie n'est ajouté.

Depuis 13-B.08 (décision PO), les Traditions universelles (V2 et Épure) suivent
la même règle : `TraditionText`, feuillets de `traditions-sheet-dress.ts`. Un
texte court y est rendu exactement comme avant.

## 4. Banc local

`next dev` seulement : `/pilote/traditions?identity=epure-juif&case=long`, ou
`&entries=[["Titre","Texte"],[null,"Texte"]]`, `&lang=en`.
