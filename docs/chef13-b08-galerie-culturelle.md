# 13-B.08 — Galerie « Souvenirs de famille » culturelle

Dix compositions (cinq univers × Intemporel Dark et Épure Light), Mobile et
Desktop, servies par le moteur A13 existant. Aucun moteur par culture.

## 1. Où vivent les choses

| Rôle | Fichier |
|---|---|
| Compositions : fonds, encres, papier | `config/gallery-compositions/index.ts` |
| Positions communes, titres, pieds | `config/gallery-compositions/layout.ts` |
| Contrat des positions reçu par les moteurs | `config/gallery-geometry.ts` |
| Sélection par l'identité enregistrée | `galleryCompositionOf` (`config/artistic-catalogue.ts`) |
| Décor extensible et titre | `components/memorial/gallery/cultural/` |
| Banc local | `app/pilote/galeries/page.dev.tsx` |

L'identité passe par `assemble-memorial.ts` puis l'adaptateur de la Galerie :
aperçu et page publique reçoivent la même composition et la même liste de
photographies, dans l'ordre de la famille.

## 2. Positions

Une géométrie par collection et par format, commune aux cinq univers (les
maquettes concordent à ± 5 px).

- **6 photographies et plus** : les six cadres de la maquette. Ce sont six
  emplacements visibles, pas une capacité : à partir de 7, « Voir plus de
  souvenirs » ouvre l'Album, qui les montre toutes.
- **2 à 5** : les positions universelles, réduites sous le titre de la maquette.
- **Avec des légendes** : les mêmes cadres, plus espacés. Les maquettes n'en
  portent pas ; leurs recouvrements cacheraient le texte des familles.
- **Première photographie en paysage** (Desktop) : centrée dans sa colonne.
- **Première photographie en portrait étroit** (Desktop) : cadre réduit de 7 %,
  pour rester entière au-dessus du bas de la scène.

Les moteurs reçoivent ces positions par un argument optionnel. Sans lui, ils
lisent les manifestes universels comme avant.

## 3. Matières

- Intemporel : Polaroid ivoire ancien, un seul fichier découpé en neuf
  (`border-image`), partagé par les cinq univers.
- Épure : cadre blanc et ombre légère, en CSS.
- Aucun filtre ni traitement sur la photographie.
- Une photographie sans légende prend le bord nu de la maquette ; avec une
  légende, la bande d'écriture habituelle.
- Le Master est coupé en haut, bande et pied (`GalleryGround`) : l'Album
  s'allonge sans étirer ni répéter d'ornement.

## 4. Album et Visionneuse

Mêmes compositions qu'avant, sur le fond de l'identité. La Visionneuse prend le
fond et l'encre de l'identité ; son tirage reste celui de la collection.

## 5. Chargement

Seuls le Master et la bande du format affiché sont demandés, pour la seule
identité affichée.

## 6. Banc

`next dev` seulement : `/pilote/galeries?identity=epure-juif&count=9&captions=1`,
ou `&photos=[["/x.jpg",1200,1600,"Légende"]]`, `&lang=es`, `&variant=dark`.
