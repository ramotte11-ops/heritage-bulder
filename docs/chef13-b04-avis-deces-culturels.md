# Chef 13 — 13-B.04 · Avis de décès, généralisation culturelle

Départ : `b9340c8`. Aucune migration, aucune ouverture commerciale : les dix
identités culturelles restent au stade `pilot`.

## Principe

L'identité artistique confirmée avec le HERO (`skin` + `artistic_universe`)
détermine l'Avis de décès. Aucun choix par rubrique, aucune donnée nouvelle.

- `config/death-notice-compositions/` : dix compositions, en données seules
  (papiers, encres, sprite d'ornements, inscription).
- `deathNoticeCompositionOf(identity)` (catalogue) : même clé que le HERO.
- `assemble-memorial` → `renderer-adapters` : la composition n'est transmise
  qu'au renderer de sa collection. Page publique, aperçu privé et Builder
  passent par les mêmes composants.
- `death-notice/sheet/DeathNoticeSheet` : le corps commun (champs, ordre,
  textes longs, papier extensible), extrait d'`DeathNoticeEpure` sans changer
  son DOM ni son CSS.
- `death-notice/cultural/` : l'habillage des dix compositions.
- `EpurePaper` accepte un papier d'extension en bande pleine largeur.

Sans composition, `DeathNoticeV2` et `DeathNoticeEpure` rendent l'Avis
universel à l'identique. Un univers inconnu est « indisponible », jamais
remplacé par l'universel.

## Textes

Une annonce longue est affichée en entier : le papier s'étend, le bas du décor
descend, le corps du texte ne rétrécit pas. « Lire plus » ne concerne pas cette
rubrique. Aucun texte de famille ni de démonstration n'est dans un raster.

## Assets

`public/assets/death-notice/{intemporel,epure}/cultures/<univers>/`, et leurs
copies empreintées servies en production. Par composition et format : Master
(941 × 1671 ou 1672 × 941) et bande d'extension en AVIF et WebP, ornements en un
WebP sans perte avec transparence. Le navigateur ne charge que le format et la
culture affichés.

## Écarts assumés avec les maquettes

- Chrétien · Intemporel · Mobile : la maquette greffe une étoile de David sur
  la croix de l'église. Pictogramme remplacé par celui du Desktop.
- Hébreu : la maquette porte une inscription fautive ; la formule neutre reçue
  en 13-B.03 est employée. Sanskrit : signe parasite de la maquette écarté.
- Épure : noms et dates gardent les polices de la collection.
- Épure Mobile : hauteur canonique 1671 px, supérieure à celle des maquettes ;
  l'espace gagné est au-dessus de l'ornement bas.
- Cinq colonnes Desktop à pas constant (celles des maquettes sont inégales).

## Inscriptions

Dessins du HERO, un fichier par culture, Desktop Intemporel seulement comme sur
les maquettes. Les statuts `validated` ne sont pas modifiés : relecture
qualifiée de l'arabe, de l'hébreu et du sanskrit toujours attendue.

## Banc d'essai

`/pilote/avis?identity=epure-juif&case=long` (développement seulement).
