# Mission 13-B.03 — les vingt HERO culturels et la galerie définitive

> Socle : `chef13-b01-socle-artistique.md`. Persistance : `chef13-b02-persistance-artistique.md`.
> Galerie : `chef13-a-ux-h-galerie-et-liberte-artistique.md`.

- Branche : `claude/hopeful-turing-b803ps`, depuis `c4965b855bc776d5252e88fc5698dee454ff0555`.
- Aucune migration, aucun déploiement, aucune fusion, aucune ouverture commerciale.

## 1. Ce qui est livré

Seize compositions nouvelles, sur le socle du pilote musulman et sans toucher aux moteurs de rendu.

| Univers | Intemporel (Sombre) | Épure (Claire) | Inscription |
|---|---|---|---|
| Musulman (13-B.01, inchangé) | Mobile, Desktop | Mobile, Desktop | سَلَامٌ قَوْلًا مِنْ رَبٍّ رَحِيمٍ |
| Chrétien | Mobile, Desktop | Mobile, Desktop | Pax tecum |
| Juif | Mobile, Desktop | Mobile, Desktop | לְזֵכֶר עוֹלָם |
| Indien | Mobile, Desktop | Mobile, Desktop | ॐ शान्तिः |
| Africain | Mobile, Desktop | Mobile, Desktop | Ubuntu |

- `config/hero-compositions/cultural-layout.ts` : ce que les compositions d'une collection ont en commun.
- `config/hero-compositions/{chretien,juif,indien,africain}.ts` : décor, encres, fenêtre photo, inscription.
- `config/artistic-catalogue.ts` : les dix identités culturelles sont au stade `pilot`. Aucune n'est ouverte aux
  familles : il faudrait `qualified` **et** une inscription `validated: true`.
- Les textes, dates et photos viennent toujours de la famille. Aucun portrait ni texte de maquette dans les fichiers.

Les huit identités ne sont plus « planifiées » : l'emplacement universel que la qualification locale leur prêtait a
été retiré. `config/artistic-qualification.ts` se réduit à un booléen, toujours `false` dans un build.

## 2. Fabrication

Sources : les quatre archives de la PO, empreintes conformes à `chef13-b01`. Les maquettes (2048 à 2096 px de grand
côté) sont **réduites** d'un même facteur en largeur et en hauteur : aucun agrandissement, aucun étirement.

- Intemporel : textes et portrait retirés, texture reconstituée avec celle de la même maquette ; fenêtre photo en
  perspective ; cadre, bouquet et son ombre au-dessus de la photo ; séparateur à part.
- Épure : papier, dessin, masque de fondu et séparateur indépendants.
- PNG sans perte (jamais en palette, sauf les masques comme pour le pilote) et AVIF 4:4:4.

Écarts assumés avec les maquettes :

- les polices sont celles des collections (décision 13-B), donc pas celles dessinées sur les maquettes ;
- les inscriptions Intemporel sont plus claires que sur les maquettes, où certaines se lisaient à peine ;
- « Pax tecum » tient sur une ligne partout (deux sur les maquettes Intemporel) ;
- Épure Desktop : quelques lavis ocre très pâles, mêlés au vêtement du portrait, ne sont pas repris ;
- Chrétien Épure Desktop : la tige basse du rameau, elle aussi sur le vêtement, est redessinée sur son tracé.

## 3. Inscriptions

Un SVG par texte : un seul tracé, `currentColor`, aucune police. « Pax tecum » et « Ubuntu » sont les dessins de la PO
vectorisés. L'hébreu et le sanskrit sont composés depuis le texte Unicode exact, puis convertis en contours (polices
sources Frank Ruhl Libre et Tiro Devanagari Sanskrit, licence OFL ; le site ne les charge pas).

**Hébreu.** Les maquettes portent des vocalisations fautives de « yehi zikhro barukh », formule qui
ne vaut que pour un homme. HERITAGE n'enregistre pas le genre de la personne. La formule intégrée est donc neutre :
לְזֵכֶר עוֹלָם, « en souvenir éternel » (Psaume 112:6). Les deux variantes prêtes, non intégrées, sont dans
`docs/chef13-b03/` :

| Fichier | Texte | Pour |
|---|---|---|
| `yehi-zikhro-barukh.svg` | יְהִי זִכְרוֹ בָּרוּךְ | un défunt |
| `yehi-zikhrah-barukh.svg` | יְהִי זִכְרָהּ בָּרוּךְ | une défunte |

Les employer demanderait une donnée de genre : décision produit.

**Sanskrit.** Les maquettes ajoutent un signe parasite sous न्ति ; il n'est pas repris.

**Aucune inscription n'est validée.** La lecture a été faite par l'exécutant, pas par une personne qualifiée.

## 4. Vignettes

Douze identités, douze vignettes distinctes (941 × 420, AVIF et JPEG, toutes sous 100 Ko). Les huit nouvelles sont
cadrées dans les vrais décors, comme celles du pilote. Les quatre existantes sont conservées. La galerie ne demande
aucun fichier de HERO.

## 5. Qualifier

`HERITAGE_LOCAL_UNIVERSES=1 npx next dev`, puis `/pilote/builder-invite` (parcours réel) ou
`/pilote/heroes?identity=epure-juif&name=…&phrase=…`.

## 6. Réserves

- Relecture qualifiée : arabe, hébreu, sanskrit. Accord PO sur « Pax tecum » et « Ubuntu ».
- Choix de la formule hébraïque (neutre ou deux variantes).
- Univers Africain : motifs géométriques et mot nguni non rattachés à une tradition précise ; à confirmer par la PO.
- Recette Safari, appareils réels et lecteurs d'écran ; recette intégrée avec base de réception.
- Réception d'UX-G en production avant toute fusion des HERO culturels.
- REST-ART-01 et la dette PostgREST restent hors de ce périmètre.

## 7. Qualification locale du 26 décembre 2026

Chromium seulement ; portrait et mires de démonstration, hors dépôt.

| Contrôle | Résultat |
|---|---|
| `npm ci`, lint, tests, typegen, tsc, build | 0 erreur ; 8 813 tests réussis, 31 ignorés déclarés |
| Seize compositions × photo paysage, noire, blanche, sujet très bas, décentrée | 80 captures, ni débordement ni liseré |
| Nom de 47 et phrase de 40 caractères, 320 à 1920 px | 48 captures, aucun débordement |
| Universel et musulman, avant et après | 20 paires, 0 pixel d'écart |
| Parcours invité réel, Mobile et Desktop | galerie, essai des cinq univers, fermeture sans écriture, cadrage, confirmation, reprise |
| Aperçu = page publique | mêmes éléments pour les dix identités culturelles (test automatique) |
| `npm run db:test` et intégration SQL du journal Premium | 2 885 vérifications, 0 échec ; intégration réussie |
