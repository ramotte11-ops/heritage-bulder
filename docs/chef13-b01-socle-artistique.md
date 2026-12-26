# Mission 13-B.01 — socle artistique commun et Hero culturel pilote

Document de réception pour les Chefs 13-A (UX-H) et 13-B (déclinaisons).

- Branche : `claude/wonderful-mayer-4odc35`
- SHA de départ : `fc0c99cca3e33a4d37650ea4e5a79c0eaf387202` (`origin/main`)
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

Le pilote n'est visible d'aucune famille.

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
   fenêtre photo, overlay ou masque, zones de texte, encre, polices,
   séparateurs, inscription.
3. L'ajouter à `HERO_COMPOSITIONS`, puis à `RESOURCES` dans le catalogue.

Aucun composant ni feuille de style à écrire. Une composition n'a qu'une
ambiance ; une seconde ambiance demandera d'étendre ce type.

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

Banc de développement (absent de la production) : `next dev`, puis
`/pilote/heroes?essai=1` ou `/pilote/heroes?identity=epure-musulman&name=…&phrase=…&photo=…`.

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
| Épure musulmane, Desktop | **14–89 %** | 2–92 % |

(Épure : masque opaque à plus de 50 %.) Le partage est donc sûr en Intemporel.
En Épure, la zone centrale (20–80 % × 5–70 %) reste entièrement visible partout,
mais un visage cadré tout à gauche perdrait jusqu'à 14 % en Desktop musulman.
Recommandation : UX-H montre l'aperçu réel avant confirmation et propose de recadrer.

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
| Heroes universels, `main` contre branche, photo chargée après activation : 3 rendus × 2 largeurs (390, 1280) × 2 jeux (court/portrait, long/paysage) | 12 captures, **0 pixel d'écart**, mesures de texte identiques |
| HTML de l'aperçu = HTML du mémorial assemblé (Intemporel Light et Dark, Épure), en Gratuit et Premium | identique (tests) |
| Pilotes à 941 × 1672 et 1672 × 941 contre les maquettes | planches de remise |
| Noms et phrases longs à 320, 390, 768, 960, 1280 | aucun recouvrement constaté |
| Photos portrait, paysage, blanche, noire | aucun halo constaté |
| Essai dans le navigateur (4 identités, annulation) | 0 requête d'écriture ; local/sessionStorage, cookies et IndexedDB vides ; à l'ouverture 4 vignettes et 0 décor HD |
| Écritures de la confirmation | non exécutées en base : seules les valeurs rendues sont testées |

Validation du dépôt, toutes en sortie 0 : `npm ci`, `npm run lint` (0 erreur,
8 avertissements), tests complets en deux moitiés (8 622 réussis, 31 ignorés,
0 échec), `next typegen`, `tsc --noEmit`, `npm run build`. Le banc
`/pilote/heroes` est absent du build. Aucun fichier supprimé.
`npm run db:test` (CI) n'a pas été lancé : rien ne change en base.

## 7. Composants partagés

Réutilisés sans modification : `config/skins.ts`, `config/offers.ts`,
`config/memorial-section-renderers.ts`, `lib/memorial/collection-access.ts`,
`lib/memorial/hero-crop-geometry.ts`, l'assembleur et ses adaptateurs,
`SkinScope`, `HeroRevealStep`, `HeroCropStep`, les actions du Builder.

Modifiés : `HeroIntemporel.tsx`, `HeroEpure.tsx`, les deux runtimes photo Dark et
`config/hero-epure-tokens.ts` (paramètres facultatifs), `collection-cards.ts`
(illustrations lues dans le catalogue), `config/decor-fingerprints.ts` et son test
(22 entrées ajoutées).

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
- Calligraphie : Amiri est un support provisoire, plus menu et moins lié que
  l'original. Les inscriptions fautives des maquettes ne sont pas intégrées.
  Le texte (Coran 36:58) et le tracé définitifs doivent être validés par une
  personne compétente. Remplacement : le SVG et `validated: true`.
- Phrase Intemporel : l'écriture disponible (La Belle Aurore) diffère nettement
  de l'anglaise de la maquette. Nom Intemporel légèrement plus maigre.
- Épure : fondu très proche mais non identique ; une touche vert pâle à gauche de
  la branche Desktop est en grande partie perdue.
- Au-delà du nom, une phrase longue en Épure Desktop descend près du bord bas.

**Techniques**
- Overlays Intemporel : 2,2 et 2,0 Mo, du même ordre que les universels (2,3 à 2,9 Mo).
- Masques Épure : 127 et 172 Ko, à cause du grain du papier.
- Safari n'a pas été testé : seul Chromium est disponible ici. À vérifier sur
  iPhone, iPad et Mac : photo projetée de l'Intemporel, masque et AVIF de l'Épure,
  rotation, photo HEIC d'une famille.

## 9. Décisions attendues

1. **Persistance.** `memorials.skin_id` n'accepte pas une identité
   « collection × univers ». Sans migration, une déclinaison culturelle ne peut
   être ni enregistrée ni publiée. Migration hors mandat, donc non écrite.
2. **Offres culturelles historiques** (`musulman`, `juif`, `hindou`) : préciser
   leur lien futur avec les univers du catalogue.
3. **Calligraphie et typographies** définitives.
4. **Réception du pilote**, avant toute autre culture.
