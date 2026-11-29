# 05-R2-B — « La dernière page » intégrée au Builder

Contrôle de fidélité de l'intégration aux compositions validées par la PO
(05-R2-A, `docs/validation/05-r2a-derniere-page`, commit `d29eea8`).

## Contenu

| Élément | Emplacement |
| --- | --- |
| Rendus du parcours intégré (28, JPEG) | `img/` |
| Planches référence / intégration côte à côte (16) | `comparaison/` |
| Script de capture | `scripts/pilot/publication-05r2b-capture.mjs` |
| Empreintes SHA-256 | `SHA256SUMS` (`sha256sum -c SHA256SUMS` dans ce dossier) |

Les rendus viennent du **vrai Builder** : le pilote de l'aperçu
(`/pilote/preview`, développement seulement) assemble le jeu de données de
l'Atelier fondateur avec le vrai `computePublicationPreview`, le vrai
`BuilderPreviewHost` et le vrai `PreviewPublicationPanel`. Seul « Confirmer »
est simulé (aucune écriture) ; il renvoie `email_unverified` pour montrer
l'interface B. Paramètres : `?publish=avis|complet&term=active|inactive&outcome=…`.

En mode publication, le pilote remplace les photographies de démonstration de
la galerie (`/pilot/a13-dynamic-polaroid`, jamais versionnées) par les trois
photographies de démonstration HERITAGE du dépôt, et le portrait par l'une d'elles.

## Fidélité

Compositions, typographies, matières, ambiances Light/Dark, Desktop/Mobile :
identiques aux références. Les écarts visibles viennent des données réelles :

- 8 ou 9 rubriques réelles (cérémonie, traditions, offrandes du jeu de données) ;
- dates complètes de l'hommage (« 1938 – 14 février 2026 »), au format de la famille ;
- libellé de rubrique « La vidéo » (libellé existant de « Rubriques visibles ») ;
- « 2 vidéos » et non « 2 vidéos prêtes » : le Builder ne connaît pas l'état de
  traitement d'une vidéo ; la phrase « Seules les vidéos dont la préparation est
  terminée au moment de la publication y figureront » le dit ;
- interface B : l'état « adresse à confirmer » (avec l'adresse réelle du compte) ;
  la saisie du code et « Tout est prêt » exigent une session réelle et sont
  couverts par les tests (`EmailVerificationStep.test.tsx`, `PreviewPublicationPanel.test.tsx`).

## Durées de l'offre complète (06-F)

Affichées seulement si le serveur constate leur mise en service :
`readPremiumTermActivation` lit `memorials.complete_until` (lecture seule) ;
la colonne n'existe que si la migration 06-F est appliquée. Sinon (`term=inactive`) :
une phrase neutre, sans aucune durée. Aucune date n'est jamais affichée.
