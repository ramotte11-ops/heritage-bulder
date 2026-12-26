# Chef 13 — 13-B.06 · Récit de vie culturel et extension rédactionnelle

Départ : `bc4ef0a`. Une migration additive, **appliquée nulle part à
distance**. Aucune ouverture commerciale : les dix identités culturelles restent
au stade `pilot`.

## 1. État des compositions

| Collection | Mobile | Desktop | Servie |
|---|---|---|---|
| Intemporel Light (5 univers) | fabriquée | fabriquée | oui, dès l'ouverture de l'identité |
| Épure Dark (5 univers) | **maquettes non reçues** | fabriquée | **non** (`awaiting: "mobile"`) |

Tant que les maquettes Mobile Épure manquent, ces cinq identités montrent le
Récit Épure universel sur les deux formats, jamais une moitié de composition. À
leur réception : fabriquer, enregistrer les fichiers, calibrer
`LIFE_STORY_CULTURAL_MEASURES.epure.mobile` (provisoire), retirer `awaiting`.

## 2. Règle rédactionnelle (toutes collections, tous univers, sans distinction Gratuit/Premium)

- 3 chapitres, 3 000 caractères chacun, 9 000 au total.
- Jusqu'à 240 caractères : le texte entier. Au-delà : un extrait de 240 au plus,
  points de suspension compris, coupé entre deux mots, puis « Lire la suite ».
- On compte des points de code Unicode, comme PostgreSQL. L'extrait se compte sur
  le texte affiché (NFC, blancs réunis), la limite sur le texte enregistré.
- Les données ne sont jamais coupées. Le feuillet garde les alinéas ; le Master
  les réunit en un paragraphe, comme auparavant.

**La saisie n'avait aucune limite depuis UX-F** : 3 000 est un plafond nouveau.
Un texte déjà enregistré plus long reste entier, lisible, publiable ; il peut
raccourcir, pas s'allonger.

## 3. Le feuillet

`LifeStoryChapterText` est commun aux universels et aux culturels. Il ouvre
`components/memorial/reading-dialog/ReadingDialog`, extrait de la fenêtre de
lecture des contributions, qui l'utilise désormais aussi (DOM et rendu
inchangés). `life-story-sheet-dress.ts` lui donne le papier, l'encre, le filet et
le motif de la composition affichée, et rien d'autre.

## 4. Atelier

Rien de saisi ou collé n'est coupé. Au-delà de 3 000, le texte reste dans le
champ, le compteur et un message disent de combien le raccourcir, « Continuer »
attend, et la dernière version valide reste enregistrée. Le navigateur prévient
avant de quitter la page.

Un brouillon d'invité trop long, écrit avant la limite, est signalé avant toute
création d'hommage : la famille revient le raccourcir, rien n'est modifié.

| Niveau | Où |
|---|---|
| Atelier | `PersonSheetStep` |
| Serveur | `commitAuthorizedDraftEdit` et confirmation artistique (`persist-edit.ts`), transfert d'invité |
| Base | `guard_life_story_length_v1`, erreur `HD418` |

Règle unique côté application : `lib/memorial/life-story-limit.ts`. Aucune autre
limite trouvée dans les schémas, instantanés, l'aperçu, la publication et la
republication.

## 5. Architecture artistique

Même principe que 13-B.04 et 13-B.05 : `config/life-story-compositions/` ne
contient que des données ; `lifeStoryCompositionOf(identity)` les lie à
l'identité confirmée avec le HERO ; `assemble-memorial` les transmet au renderer
de la collection ; `life-story/cultural/` les habille. Aucun choix ajouté.

Assets : `public/assets/recit-de-vie/{intemporel,epure}/cultures/<univers>/`.

## 6. Changements visibles dans les Récits universels

Leurs Masters sont intouchés ; un texte de 140 caractères au plus est rendu au
pixel près comme avant. Changent seulement :

- l'extrait (240 au lieu de 140), « Lire la suite », le feuillet modal ;
- l'élision française de l'introduction : « le parcours d’Ahmed » ;
- les guillemets « … » ne se séparent plus de leur mot en fin de ligne.

## 7. Migration (aucune étape n'est autorisée à ce jour)

`20261226140000_chef13_b06_life_story_limit.sql` : une fonction et un
déclencheur sur `memorial_drafts`. Aucune donnée, colonne ou fonction existante
touchée.

1. `supabase/verifications/chef13_b06_preflight.sql` : zéro ECHEC.
2. La migration, après celles de 13-B.02 et UX-H dans l'ordre des dates.
3. `supabase/verifications/chef13_b06_postflight.sql` : zéro ECHEC.
4. Le code 13-B.06.

Le code et la migration ne dépendent pas l'un de l'autre. Entre 3 et 4, un texte
de plus de 3 000 caractères saisi dans l'ancien atelier serait refusé avec le
message d'erreur général : enchaîner les deux.

Retour arrière : `supabase/rollbacks/20261226140000_chef13_b06_life_story_limit.down.sql`,
toujours possible.

## 8. Écarts assumés avec les maquettes

- Police de la collection (EB Garamond), décision PO déjà appliquée aux autres
  rubriques.
- Titres validés conservés ; « Son histoire, personnalité » et
  « personalité » des maquettes ne sont pas reproduits.
- Aucune inscription ajoutée.

## 9. Bancs et preuves

- `/pilote/recits?identity=intemporel-juif&n10=3000` (développement seulement).
- `scripts/db/life-story-limit-contract.sh`, dans `npm run db:test` : 9 000
  caractères enregistrés, publiés et republiés à l'identique, refus, textes
  antérieurs, retour arrière.
