# 13-B.15 — Aperçus culturels et appellation Essence

Base : `8ec92b58f847ab13804c32608dabd91a454c1d46` (`main`), qui contient 13-B.13 et 13-B.14.
Version en ligne au moment du constat : `db950ec`. Elle contient l'anomalie.
Aucune migration, aucun asset, aucune composition, aucun droit ni moteur modifié.

## 1. Cause

**Aperçu complet du Builder, avant la première publication.** `ContributionsV1Section` posait
le décor de l'identité, puis montait `ContributionsBuilderPreview` sans le lui transmettre.
Depuis 13-B.13 (`cc9ff48`), ce composant pose lui-même un décor, vide par défaut : il
effaçait celui de l'hommage. Les dix identités culturelles montraient donc la rubrique
Essence. L'étape Contributions, qui transmet le décor, n'était pas touchée ; les tests de
13-B.13 ne couvraient qu'elle.

**Étape Contributions, cultures Intemporel.** Second défaut, trouvé pendant le contrôle :
l'ambiance sombre du HERO était appliquée aux cartes, alors que la composition est claire.

La page publique et l'aperçu d'un hommage déjà publié suivent un autre chemin : ils étaient justes.
La Vidéo était juste partout. Aucune donnée enregistrée n'était fausse.

## 2. Corrections

| Fichier | Correction |
|---|---|
| `components/memorial/contributions/ContributionsV1Section.tsx` | L'identité est transmise à la démonstration. |
| `components/builder/ContributionsPreparation.tsx` | La variante des cartes est celle de la composition. |
| `lib/i18n/dictionaries/{fr,en,es}.ts` | `style.universe.universel` : « Essence ». |
| `components/memorial/assembly/identity-previews.test.tsx` | 12 identités × 2 formats, par la vraie chaîne d'assemblage. |

## 3. Matrice des douze identités

Identique sur Mobile (390 px) et Desktop (1 440 px).

| Identité | Contributions : étape | Contributions : aperçu complet | Contributions : page publique | Vidéo : étape | Vidéo : aperçu complet | Vidéo : page publique |
|---|---|---|---|---|---|---|
| Essence Intemporel | juste | juste | juste | juste | juste | juste |
| Chrétien, Musulman, Juif, Indien, Africain — Intemporel | **corrigé** (variante) | **corrigé** (décor) | juste | juste | juste | juste |
| Essence Épure | juste | juste | juste | juste | juste | juste |
| Chrétien, Musulman, Juif, Indien, Africain — Épure | juste | **corrigé** (décor) | juste | juste | juste | juste |

Preuve : Chromium sur les pages pilotes, sauf la Vidéo publique et l'aperçu d'un hommage
déjà publié, vérifiés par le test d'assemblage seulement. Rien n'a été vérifié sur le site en
ligne, sous Safari ou sur un appareil réel.

Parcours complet du Builder invité, 390 et 1 440 px : Essence → Juif Intemporel → Juif Épure →
Africain Épure → aperçu → rechargement et reprise → aperçu → Essence. Chaque étape montre
l'identité attendue. Côté compte, le changement et la reprise sont couverts par les tests.

## 4. Appellation Essence

« Essence » est le même mot en français, anglais et espagnol, comme « Intemporel » et « Épure ».
Un seul libellé alimente toutes les surfaces :

| Surface | Avant (fr / en, es) | Après |
|---|---|---|
| Galerie des univers | Universel / Universal | Essence |
| Titre de la galerie des créations | Universel / Universal | Essence |
| « Mon style » : choix de l'univers | Universel / Universal | Essence |
| « Mon style » : « Style actuel : … » | Universel · Intemporel · Claire | Essence · Intemporel · Claire |
| Titre de l'aperçu personnalisé | Universel · Intemporel | Essence · Intemporel |

Les récapitulatifs, l'espace familial, l'administration et les courriels n'affichent pas le nom
de l'univers : rien à y corriger. Un test interdit le retour de l'ancien nom dans les trois langues.

Inchangés : `universel`, `intemporel-universel`, `epure-universel`, `artistic_universe` nul en
base et dans les brouillons, noms de fichiers, `workingName` (interne, jamais affiché).

## 5. Non-régression

HTML des neuf rubriques de l'aperçu complet comparé avant et après la correction du décor, sur
26 cas (12 identités × 2 formats, et Essence Sombre × 2) : seule la rubrique Contributions des
identités culturelles change. Essence est identique. Le moteur de placement 13-B.14 n'est pas modifié.

## 6. Coordination

- **Chef 13-A** : `ContributionsPreparation.tsx` et le libellé de « Mon style » changent ; ni
  structure, ni parcours, ni accessibilité.
- **Chef 16** : confirmer « Essence » non traduit en anglais et en espagnol.
- Limite antérieure, non traitée : l'aperçu fictif des Contributions n'existe qu'en français ;
  en anglais et en espagnol, un message l'indique.
