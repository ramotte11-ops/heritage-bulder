# COR-01 — Décors : légers, et dans le bon ordre

Les Masters Studio ne sont jamais modifiés. Ce document dit comment la page les
diffuse, et quoi faire quand un Master change.

## Ce que reçoit le navigateur

1. **Le HERO et la photo de la famille d'abord.** La photo est demandée en
   priorité haute. En cas d'erreur, elle est redemandée une fois après 1,5 s, à
   une adresse à peine différente (`&retry=1`) : Safari garde en mémoire l'échec
   d'une adresse préchargée et ne renverrait pas la demande.
2. **Les décors des rubriques suivantes ensuite**, à moins d'un écran de la
   lecture. Le serveur pose `data-decor="wait"` sur chaque rubrique après la
   première ; `components/memorial/assembly/decor-gate.ts` l'enlève. Sans
   JavaScript ou à l'impression, rien n'est retenu. Si le script n'arrive jamais,
   la feuille de style libère les décors au bout de 12 s. À un changement de
   collection, les rubriques sont retenues de nouveau avant que les nouveaux
   composants n'arrivent.
3. **Un fichier AVIF à la place du PNG**, quand le navigateur le lit. Sinon, le
   Master lui-même. La correspondance est dans `config/decor-derivatives.ts`.

En attendant son décor, une rubrique montre le ton de son papier
(`lib/memorial/decor/decor-ground.ts`), posé un pixel en retrait des bords : il
n'en reste rien une fois le décor dessiné.

## Dans le code

| Besoin | Outil |
|---|---|
| Décor en `background-image` ou en variable CSS | `decorLayers` / `decorVars` |
| Décor dans une balise `<img>` | `DecorPicture` |
| Décor dans une `<image>` SVG, montée par un geste | `decorFile` |
| Photo privée déjà téléchargée dans l'aperçu | `LoadedPhotos` |

Dans une `<picture>`, le Master est toujours la dernière `<source>`, jamais le
`src` : Firefox retombe sur le `src` quand la page retire l'image, et le
téléchargerait pour rien.

`LoadedPhotos` garde, dans la mémoire de la page seulement, l'adresse signée
d'une photo déjà affichée, tant qu'il lui reste au moins une minute. Chaque
ouverture de l'aperçu reste autorisée par le serveur ; une photo retirée ou
remplacée n'est plus dans sa réponse, donc plus affichée. Aucune durée de cache
n'est allongée.

## Limite connue, antérieure à COR-01

Dans WebKit 26.6, un élément positionné ou transformé à l'intérieur d'un
`<foreignObject>` SVG est dessiné sans l'échelle ni la position du SVG. La photo
du HERO utilise ce montage dans les deux collections : dans le WebKit d'essai,
elle est décalée et son masque n'est pas appliqué. À vérifier sur un vrai iPhone
avant toute correction (QG-APPLE-01).

## Quand un Master est remplacé

1. Encoder : `node scripts/decor-derivatives/encode.mjs <master> <qualité> <sortie.avif>`.
2. Mesurer la fidélité avec SSIMULACRA2. Le seuil est **90**, sans perte visible.
   Sous le seuil, augmenter la qualité. Si le gain est faible, ne pas garder de
   dérivé : le Master est servi tel quel.
3. Nommer le fichier `<sha256>-<nom>.avif` dans `public/assets/fingerprinted/`,
   puis mettre à jour `config/decor-derivatives.ts` et
   `scripts/decor-derivatives/manifest.json`.

`config/decor-derivatives.test.ts` échoue si un Master a changé sans son dérivé.
Dans le doute, retirer la ligne du Master dans ces deux fichiers suffit : il
reprend aussitôt sa place.

## Revenir en arrière

Annuler le commit, sans toucher à la base : aucune migration, aucun réglage.
