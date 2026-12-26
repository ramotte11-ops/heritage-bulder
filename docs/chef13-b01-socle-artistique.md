# Mission 13-B.01 — socle artistique commun et Hero culturel pilote

Document de réception pour les Chefs 13-A (UX-H) et 13-B (déclinaisons).

- Branche : `claude/wonderful-mayer-4odc35`
- SHA de référence : `af19391433783ae52b91b6918473cca57fc73e9b` (`main` après CI-01), fusionné
  dans la branche ouverte sur `fc0c99cca3e33a4d37650ea4e5a79c0eaf387202`. L'écart entre
  les deux ne porte que sur CI-01 ; ses fichiers sont conservés sans modification.
- SHA final : tête de la branche, donné dans le compte rendu de remise.
- Aucun déploiement, aucune migration, aucune fusion.

## 1. Ce qui est livré

1. Un catalogue artistique unique : 2 collections × 6 univers.
2. Les deux Heroes universels acceptent une **composition** facultative. Sans
   elle, leur HTML calculé et leurs pixels sont inchangés (§ 6).
3. Quatre compositions pilotes, univers Musulman : Intemporel Dark Mobile et
   Desktop, Épure Light Mobile et Desktop.
4. Un contrat d'essai sans écriture pour la galerie UX-H.
5. Une correction commune : la photo n'est plus étirée avant l'activation de la
   page (§ 5).

Le pilote n'est visible d'aucune famille : ni page de sélection culturelle, ni
invitation après la révélation du Hero, ni parcours par culture, ni second moteur
de comparaison.

### Sources artistiques reçues

| Archive (nom PO) | SHA-256 |
|---|---|
| hero desk èpure.zip | `a895fa3a7d1ff5860aa178852e2f1b30122f2034b999770cc2a30ab877a973e4` |
| hero desk intemporel.zip | `d88fdc34e11ea35ef53eb08018287afacac2f5ff611287280d3da401a05d4292` |
| hero épure mobile.zip | `b9be91281b7705c252ee0d8e82a665aad03bd0301d65b0e694d708c3259a105a` |
| hero intemporel mobile.zip | `7822ebdf8fa6c43dd994fa93655a5b122c13e8abd1728244d8f7c72647d2766d` |
| image1-4.png (identique dans les quatre archives) | `7e9656e168723501ad9377136f3c1b6355b083c31c65f04899794024874d9950` |
| HERITAGE_13B_HERO_PILOTE_MUSULMAN.zip | `5776b2216651ae9a0d24079b214e45d2e5173a2ddc58e6ea382647bc2ba85b1d` (conforme) |

Vingt maquettes présentes, cinq univers par archive. Les quatre maquettes
musulmanes sont celles du pilote, à l'octet près. Les seize autres n'ont pas été
fabriquées. La calligraphie annoncée en WebP est livrée en PNG.

## 1 bis. Calligraphie — à valider par la PO

Un seul SVG pour les quatre Heroes (15 Ko, un tracé, `currentColor`, aucune police) :
`public/assets/hero/cultures/musulman/yasin-36-58.svg`. Chaque composition donne sa
couleur (`inscriptionInk`).

**La référence fournie est rognée en bas.** Le tanwîn final de رَحِيمٍ y est réduit à un
trait coupé : reproduit tel quel, le verset serait fautif. Il a été complété avec le
tanwîn intact de رَبٍّ, pris dans la même image. C'est le seul ajout.

Contrôle : 30 formes retrouvées, aucune encre de la source perdue au-delà de
2 pixels (sur 2 243). Les pointes les plus fines sont légèrement épaissies et les
angles à peine adoucis, car la source est elle-même une petite image agrandie.
La lecture lettre à lettre a été faite par l'exécutant, pas par une personne
qualifiée. `validated` reste à `false`, donc l'univers reste fermé, jusqu'à
l'accord de la PO.

## 2. Contrat du catalogue — `config/artistic-catalogue.ts`

`ARTISTIC_CATALOGUE` : 12 identités, `id` = `<collection>-<univers>`.

| Champ | Sens | Source |
|---|---|---|
| `collection`, `family`, `ambiances` | collection, famille de cadrage, ambiances réellement rendues | `config/skins.ts` |
| `universe` | universel, musulman, juif, chretien, indien, africain | catalogue |
| `UNIVERSES[u].historicalSkin` | identifiant culturel historique (`musulman`, `juif`, `hindou`) ou `null` | `config/offers.ts`, pour information |
| `stage` | `qualified`, `pilot` ou `planned` | catalogue |
| `persistedSkin` | valeur de `memorials.skin_id` qui enregistre l'identité, ou `null` | catalogue |
| `thumbnail` | carte légère 941 × 420, AVIF et JPEG, moins de 100 Ko | `config/decor-fingerprints.ts` |
| `heroRenderer` | composant qui dessine | `config/memorial-section-renderers.ts` |
| `heroComposition` | composition culturelle, `null` pour un universel | `config/hero-compositions/` |

Une identité s'ouvre aux familles (`isOpenToFamilies`) si elle est `qualified`,
enregistrable, de collection ouverte, **et** si son inscription est validée.
Aujourd'hui seules les deux universelles le sont. Une identité `planned`
n'expose ni vignette, ni rendu.

Le catalogue n'accorde aucun droit : `lib/memorial/collection-access.ts` reste
seul juge, côté serveur.

### Ajouter une déclinaison (Chef 13-B)

1. Déposer les assets et leurs copies empreintées, compléter `DECOR_FINGERPRINTS`.
2. Écrire `config/hero-compositions/<univers>.ts` (types dans `types.ts`) :
   fenêtre photo, overlay ou masque, zones de texte, encres,
   séparateurs, inscription.
3. L'ajouter à `HERO_COMPOSITIONS`, puis à `RESOURCES` dans le catalogue.

Les polices sont celles de la collection (`HERO_COLLECTION_FONTS`), jamais d'une
culture. Aucun composant ni feuille de style à écrire. Une composition n'a qu'une
ambiance : Dark en Intemporel, Light en Épure.

## 3. Interfaces pour UX-H (Chef 13-A)

| Besoin | Interface |
|---|---|
| Choix initial universel | `universalIdentities(offeredArtisticIdentities(skin, actor))` |
| Univers disponibles | `availableUniverses(identities, collection?)` |
| Vignettes sans Master HD | `identity.thumbnail` |
| Aperçu avec les vraies données | `<ArtisticHero identity skinVariant hero photo language />` |
| Essayer | `startArtisticTrial`, `tryArtisticIdentity`, `tryArtisticAmbiance` |
| Annuler sans perte | `cancelArtisticTrial` |
| Confirmer | `resolveArtisticConfirmation` |

- `offeredArtisticIdentities` s'appelle côté serveur.
  `reviewableArtisticIdentities` inclut les pilotes : jamais sur un écran famille.
- `resolveArtisticConfirmation` rend `unchanged`, `confirmable { skin, skinVariant }`
  ou `unavailable`. Il n'écrit rien : l'écran passe ces deux valeurs aux écritures
  existantes (`saveSkinAction`, `saveSkinVariantAction`, brouillon invité), qui
  revérifient les droits.
- Aucun contenu du mémorial n'entre dans un essai : photo, cadrages et textes ne
  peuvent pas être modifiés.
- Un mémorial d'une offre culturelle historique est hors catalogue :
  `startArtisticTrial` rend `null` et la liste est vide.

`artistic-trial.ts` n'est qu'une suite de valeurs, sans écran ni comparaison : la
révélation du Hero (T08) et sa comparaison restent le seul moteur.

Rendu isolé pour la qualification (`next dev` seulement, absent de la production,
sans sélecteur) : `/pilote/heroes?identity=epure-musulman&name=…&phrase=…&photo=…`.

## 4. Cadrages : ce qui est partagé, ce qui diffère

Un cadrage appartient à la collection, pas à l'univers. L'Intemporel musulman
lit `photo.crop`, l'Épure musulmane `photo.cropsBySkin.epure`. Démontré par test :
la photo est placée à l'identique dans la fenêtre de cadrage. La **découpe** de
cette fenêtre par le décor, elle, varie. Part visible mesurée :

| Hero | Horizontal | Vertical |
|---|---|---|
| Intemporel Dark universel, Mobile | 0–100 % | 6–94 % |
| Intemporel musulman, Mobile | 0–100 % | 3–97 % |
| Intemporel Dark universel, Desktop | 0–100 % | 1–99 % |
| Intemporel musulman, Desktop | 0–100 % | 0–100 % |
| Épure universelle, Mobile | 0–100 % | 0–95 % |
| Épure musulmane, Mobile | 0–100 % | 0–85 % |
| Épure universelle, Desktop | 0–85 % | 0–78 % |
| Épure musulmane, Desktop | 0–83 % | 0–100 % |

(Épure : masque opaque à plus de 50 %.) L'expérimentation coupait 14 % du bord
gauche en Épure Desktop. La fenêtre a été recalée : le bord gauche est désormais
entier. Part du visible universel conservée : Desktop 94 % (perte sur le fondu
droit), Mobile 88 % (l'ornement monte plus haut). La zone centrale reste visible.

**Conclusion : cadrages compatibles, sans recadrage obligatoire.** Seul un sujet
placé dans les 15 % du bas en Épure Mobile gagnerait à être recadré ; l'aperçu
réel avant confirmation suffit à le voir.

## 5. Photo étirée avant l'activation de la page

**Confirmé sur `main`, pour les deux Heroes universels.** Les dimensions de la
photo n'étaient lues qu'à l'événement `load`. Sur une page rendue par le serveur,
la photo peut être chargée avant que React n'écoute : l'événement est perdu et la
photo reste déformée, **définitivement**, pas seulement avant activation. Dans nos
mesures, avec une photo servie immédiatement, les 12 captures de `main` différaient de celles de la branche (photo étirée).

Correction (`components/memorial/hero/use-hero-image-size.ts`) : une image déjà
chargée est mesurée à l'activation ; tant que ses dimensions sont inconnues, elle
couvre sa fenêtre autour du point focal, sans déformation. Le zoom de la famille
ne s'applique qu'à l'activation. C'est le seul changement visible sur les Heroes
universels, et il touche aussi les mémoriaux existants.

## 6. Non-régression et qualification

| Contrôle | Résultat |
|---|---|
| Heroes universels, `main` contre branche, photo chargée après activation : 3 rendus × 2 largeurs (390, 1280) × 2 jeux (court/portrait, long/paysage) | 12 captures, **0 pixel d'écart**, mesures de texte identiques (refait après les derniers changements) |
| HTML de l'aperçu = HTML du mémorial assemblé (Intemporel Light et Dark, Épure), en Gratuit et Premium | identique (tests) |
| Pilotes à 941 × 1672 et 1672 × 941 contre les maquettes | planches de remise |
| Noms et phrases longs à 320, 390, 768, 960, 1280 | aucun recouvrement constaté |
| Photos portrait, paysage, blanche, noire | aucun halo constaté |
| Essai, annulation, confirmation | aucun appel réseau, stockage ni cookie (test). Mesuré aussi dans Chromium lors de la première livraison : à l'ouverture, 4 vignettes et 0 décor HD |
| Écritures de la confirmation | non exécutées en base : seules les valeurs rendues sont testées |

Validation, toutes en sortie 0 : `npm ci`, `npm run lint` (0 erreur, 7
avertissements), tests complets en deux moitiés (8 624 réussis, 31 ignorés, tous
déclarés selon la garde CI-01, 0 échec), `next typegen`, `tsc --noEmit`,
`npm run build`.

Contrôles CI-01 rejoués sur PostgreSQL local jetable : `npm run db:test`
(2 803 réussis, 0 échec) et `premium-journal-integration.sh` (33 réussis, aucun
ignoré). Aucun asset ni migration de `main` supprimé ou modifié ; workflow et
gardes inchangés. La page de rendu isolé est absente du build.

## 7. Composants partagés

Réutilisés sans modification : `config/skins.ts`, `config/offers.ts`,
`config/memorial-section-renderers.ts`, `lib/memorial/collection-access.ts`,
`lib/memorial/hero-crop-geometry.ts`, l'assembleur et ses adaptateurs,
`SkinScope`, `HeroRevealStep`, `HeroCropStep`, les actions du Builder.

Modifiés : `HeroIntemporel.tsx`, `HeroEpure.tsx`, les deux runtimes photo Dark et
`config/hero-epure-tokens.ts` (paramètres facultatifs), `collection-cards.ts`
(illustrations lues dans le catalogue), `config/decor-fingerprints.ts` et son test
(21 entrées ajoutées).

Nouveaux : `config/artistic-catalogue.ts`, `config/hero-compositions/`,
`lib/memorial/artistic-choices.ts`, `lib/memorial/artistic-trial.ts`,
`ArtisticHero.tsx`, `CulturalInscriptionLayer.tsx`, `use-hero-image-size.ts`, deux
feuilles `*.composition.module.css`, le banc `app/pilote/heroes/`, trois fichiers
de tests, les assets `cultures/musulman/` et deux vignettes.

Le mémorial assemblé (page publique) ne sait pas encore afficher une composition :
aucun mémorial ne peut en enregistrer une. Il faudra la transmettre par
l'adaptateur du Hero lorsque la persistance sera décidée.

## 8. Réserves

**Artistiques (réception PO)**
- Calligraphie : voir § 1 bis. En Intemporel, son vert est éclairci par rapport à la
  maquette pour rester lisible à 320 px.
- Typographies arrêtées par la PO, donc écarts voulus avec les maquettes : La Belle
  Aurore (phrase Intemporel), Playfair Display et Inter (nom et dates Épure).
- Fondu Épure : bas du Desktop adouci, très proche de la maquette mais non identique.
  La touche vert pâle à gauche de la branche Desktop est plus légère.
- Une phrase longue en Épure Desktop descend près du bord bas, sans le toucher.

**Techniques**
- Overlays Intemporel : 2,2 et 2,0 Mo, du même ordre que les universels (2,3 à 2,9 Mo).
- Masques Épure : 127 et 195 Ko, à cause du grain du papier.
- Safari n'a pas été testé : seul Chromium est disponible ici. À vérifier sur
  iPhone, iPad et Mac : photo projetée de l'Intemporel, masque et AVIF de l'Épure,
  rotation, photo HEIC d'une famille.

## 9. Décisions attendues

1. **Persistance.** `memorials.skin_id` n'accepte pas une identité
   « collection × univers ». Sans migration, une déclinaison culturelle ne peut
   être ni enregistrée ni publiée. Migration hors mandat, donc non écrite.
2. **Calligraphie** : accepter le tanwîn final rétabli, ou fournir une référence
   non rognée. Puis `validated: true`.
3. **Offres culturelles historiques** (`musulman`, `juif`, `hindou`) : préciser
   leur lien futur avec les univers du catalogue.
4. **Réception du pilote**, avant toute autre culture. Réception d'UX-G en
   production recommandée avant toute fusion.
