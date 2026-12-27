# 13-B.12 — Contributions des proches culturelles

Vingt compositions (cinq univers × Intemporel / Épure × Mobile / Desktop) habillent la rubrique « Contributions des proches ». Un seul moteur : celui de A15, inchangé.

## Ce que la culture change

- Le fond, ses arches et ornements : trois tranches (haut, milieu répétable, bas), pour suivre la hauteur du contenu.
- Les séparateurs : un rameau par composition, des filets tracés par le code.
- Les couleurs du titre, du sous-titre, des boutons et des filets.
- La marque (arbre, « HERITAGE ») disparaît, sans remplacement.

La rubrique est toujours en Light, même si l'hommage est en Dark.

## Ce qu'elle ne change jamais

- Les cartes de messages, la carte « Pour la famille » et le polaroid : `ContributionCards.tsx` et `contributions-dress.tsx` ne connaissent pas la composition ; un test le vérifie.
- Les droits, le dépôt, la modération, la lecture, la visionneuse, « Voir tous les messages ».
- La rubrique universelle, Intemporel et Épure : aucun pixel modifié.

## Où cela se trouve

| Élément | Fichier |
| --- | --- |
| Compositions (ressources, encres) | `config/contributions-compositions/` |
| Choix selon l'identité du HERO | `contributionsCompositionOf` (`config/artistic-catalogue.ts`) |
| Transmission, aperçu et page publique | `assemble-memorial.ts`, `renderer-adapters.ts` |
| Contexte et variables d'encre | `components/memorial/contributions/contributions-composition.tsx` |
| Séparateurs | `components/memorial/contributions/CulturalSeparator.tsx` |
| Ressources | `public/assets/contributions/cultures/` et leurs copies à empreinte (82) |

L'adaptateur ne transmet une composition que si sa collection est celle de l'hommage.

## Correction Vidéo

Intemporel africain, Desktop : les filets délimitent les boutons de sélection et l'anneau de lecture, ils doivent donc atteindre 3:1. `lineDesktop` porte le filet de `#E6916A` (2,54:1) à `#F2AA86` (3,20:1). Mobile (3,22:1), fond, ornements, voiles et épaisseurs sont inchangés.

## Banc d'essai

`/pilote/contributions-public?c=<collection>-<univers>&n=5` ; `long=1`, `large=1`, `lang=`, `depot=1`, `n=0` (état vide). Développement seulement.

## Réserves

- Une signature de 48 caractères déborde de sa carte en Desktop, univers universels compris : les cartes étant gelées, rien n'est modifié.
- L'aperçu de l'étape A15 du Builder reste générique ; l'aperçu complet et la page publique portent la composition.
- Safari, appareils réels, lecteurs d'écran et dépôt sur Supabase réel non testés.

## Capacité vidéo

Le Product Owner confirme 6 vidéos et 1 200 s cumulées (réception 13-B.11). Aucune modification.
