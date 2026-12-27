# 13-B.11 — Vidéo hommage culturelle

Vingt compositions (cinq univers × deux collections × Mobile / Desktop) pour
l'**unique** moteur vidéo. Aucun SQL, aucune migration, aucun déploiement.

## Un seul moteur

`VideoHommageV1` reçoit une prop facultative `composition` : des données
(`config/video-compositions/`), sans état ni règle. Sans elle, le rendu
universel (Intemporel et Épure) est celui d'avant. Le chemin est celui des
autres rubriques : `videoCompositionOf(identité)` → contexte d'assemblage →
adaptateur → rubrique. Une composition d'une autre collection est ignorée.

Une composition porte deux fonds, une teinte de papier par format et quatre
encres. Elle ne porte ni photographie, ni vignette, ni titre, ni durée, ni
limite, ni police. La géométrie est celle de la collection, dans la feuille de
style (`[data-dress="cultural"]`), en pixels de la maquette.

Lecteur, adresses signées, états, limites, « Voir plus de vidéos », publication
et droits : inchangés. Les sélecteurs reprennent la structure de l'Épure.

## Règles de composition

- Intemporel culturel en Dark, Épure culturelle en Light.
- Titres en EB Garamond Medium Italic, rangées en EB Garamond Medium. Le texte
  n'est jamais dans l'image.
- Une vidéo : le lecteur seul, centré. Deux : la liste centrée sur le lecteur
  (Desktop). Trois : la maquette. Aucun emplacement fictif.
- Une vidéo portrait est montrée entière, dans le même cadre.
- Un titre trop long est coupé visuellement ; le nom accessible reste complet.

## Capacité

Le contrat en vigueur dans le dépôt est de **6 vidéos et 1 200 s** (10-B3,
`lib/memorial/video/video-capacity.ts`), trois vidéos étant montrées dans la
scène. La mission cite 3 vidéos et 600 s, le plafond antérieur. Rien n'a été
modifié : c'est une règle commerciale, à arbitrer par le Chef.

## Ressources

`public/assets/video-hommage/cultures/` : vingt fonds, AVIF et WebP, copiés sous
empreinte dans `public/assets/fingerprinted/`. Les textes, la marque, les
photographies et les sélecteurs des maquettes en ont été retirés. Seul le fond
du format affiché est téléchargé.

Africain Intemporel Mobile : les rosaces d'angle et le motif du titre sont
remplacés par les losanges de la référence Desktop.

## Contrôle local

`/pilote/video?c=epure-juif&w=390&n=3` (rubrique) et
`/pilote/preview?skin=epure&universe=juif&videos=1&hls=http://localhost:4400/`
(vrai aperçu). Pages de développement, absentes de tout build de production.
