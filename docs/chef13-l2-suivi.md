# 13-L2 — Parcours multicollection : fichier de suivi

Fichier local de reprise (mission « ORDRE DE MISSION 13-L2 », GO développement
local, STOP intégration distante). Mis à jour à chaque sous-lot commité.

- Base imposée : `2e3767dd76af1118718902e6148740ddecbcf136`
- Branche / worktree : `opus/chef13-l2-parcours-multicollection` dans `/home/user/heritage-l2`
- Interdits (toujours en vigueur) : aucun accès Supabase distant, aucune migration
  distante, aucun push, aucune PR, aucune fusion, aucun Deploy Preview ni
  déploiement Netlify, aucune modification des protections temporaires
  (`COLLECTIONS.epure.openToFamilies = false`, liste d'acceptation vide),
  aucune interférence avec SYNC-02-C.

## État des sous-lots

| Sous-lot | État | Commit |
|---|---|---|
| L2-0 Préflight | fait | — (aucun fichier) |
| L2-F Modèle, validations, migration additive, action `saveSkinAction` | **commité** | `0ff59f0d1793d06ff3b6e7f623207da4f5af5069` |
| L2-A Double cadrage | **commité** | `6018983e596f9f1be4bee17668a8557d9d0c521f` |
| L2-C1 Marge Polaroid Intemporel + plancher 0,85 dans l'outil + preuve V3 (SQL) | **commité** | `cc54521b04f9344e363635fbf508422b7632e3cb` |
| L2-C2 Hero Épure (`HeroEpure`, registre, verrou, ressources) | **commité** | `19451782e28da57a63d429b7f88aeabe66ab637a` |
| L2-B/C3 Sélection + révélation (autre collection, ajuster, confirmer) | **commité** | `fbdd8baf508b889b6ad41e90e929e8526d91d99b` |
| L2-D « Changer de style » | **commité** | `2c6cf3a7d2237d72c46a45b083b1e3ac6eda3076` |
| L2-E Comparaison dans l'aperçu privé | **commité** | `e36250abde2953c0c628e65895bf7f24b14634b9` |
| L2-Q Contrôles, captures, calibration du nom Épure, rapport final | **commité** | `8a08b94bc3115b6db86b1b67c96d4f1b15557a73` |
| L2-R1 Finalisation : illustrations du sélecteur, « Choisir cette collection » direct | **commité** | `71d338374a5dbf061e1486db348ca7312564f482` |
| L2-I Intégration : main fusionnée dans la branche, rapport final versé, push + PR | **commité** | voir `git log` (« 13-L2-I ») |

## L2-F — réalisé

- `lib/memorial/hero-crop-geometry.ts` : profils de fenêtre (`HERO_CROP_COVER_PROFILE`
  par défaut = comportement historique au bit près ; Intemporel 4:5 plancher 0,85 ;
  Épure 941:1040 plancher 0,86), `minHeroCropZoom`, ancrage haut sous le zoom 1,
  `isHeroCropUnderfilled`, `EPURE_DEFAULT_HERO_CROP`, part visible Desktop E2H.
- `types/hero.ts` + `lib/memorial/hero.ts` : `hero.photo.cropsBySkin.epure` additif,
  `setHeroCollectionCrop`, `readHeroCollectionCrop`, `heroCropsRespectFloors`,
  `HERO_CROP_ZOOM_FLOOR` ; `setHeroCrop` applique désormais le plancher 0,85 et le plafond 3.
- `lib/memorial/edit-authorization.ts` : cible `hero.photo.cropsBySkin` (49 cibles),
  modifiable après publication comme `hero.photo.crop`.
- `lib/memorial/persist-edit.ts` : planchers revérifiés côté serveur quand une
  cible de cadrage change (`invalid_photo_crop`).
- Brouillon invité V3 : `cropsBySkin` et `skinId` optionnels (pas de V4) ;
  transfert de `cropsBySkin` ; `guestDraftCollection` lit `skinId`.
- `app/builder/[memorialId]/hero-reveal-actions.ts` : `saveSkinAction(memorialId,
  expectedSkin, skin)` (cible `skin` de 13-L1, `canUseCollection` côté serveur ;
  la variante Intemporel stockée n'est pas touchée).
- Migration additive `supabase/migrations/20261215090000_chef13_l2_hero_crops_by_skin.sql`
  (+ rollback, pré/postflight, contrat `scripts/db/hero-crops-contract.sh`).

SHA-256 :

| Fichier | SHA-256 |
|---|---|
| migration | `7af18771d00c0327e541555c069afc839a84273e48ef9fc794d8445f0e4aff39` |
| rollback | `7b17fa6b88e027b6eb2d15a38e8beda156491750b5efd8cd0a1707b36a9de166` |
| préflight | `6293d6ff77ca28ac4613f92d25aed5cc7a36b9f0cc27413c0d0296756c438cde` |
| postflight | `11b2a82197858f127be8a81c2015f25add501c226d4e57636b1234a36a7cca01` |
| contrat SQL | `2bbe27179c0b3aab3f1862048063b845de718c21037d3da15ffc0e689e59a5e1` |

md5 `prosrc` de `check_post_publication_content_v1` : 11-D `ec88e4ac776afc29385bfff969930c1e`
→ 13-L2 `84ad6b6d3843f796997c5f01e6609447`.

Tests L2-F exécutés :
- banc PostgreSQL 16 local (`scripts/db/test-local.sh`) : 2717 réussis, 0 échec ;
- vitest ciblé : géométrie et `cropsBySkin` (37), brouillon invité (13),
  `persist-edit` (15), actions de révélation (45), `lib/guest-draft` (128),
  `lib/memorial` + `app/builder` (2763) ;
- les six commandes AGENTS.md avant commit.

## Décisions techniques

1. **Pas de bandes latérales.** Le dézoom sous 1 n'ouvre jamais de bande sur les
   côtés. Le plancher effectif d'une photo est donc `max(plancher, couverture
   horizontale)`. Une photo plus étroite que la fenêtre (portrait 3:4 en Intemporel 4:5)
   ne peut pas descendre sous 1. C'est conforme à l'étude (« 0,85 centré : passe-partout,
   rejeté ») ; **à signaler au rapport**.
2. Les zooms historiques sous le plancher ne sont jamais rejugés tant que l'édition
   ne touche pas au cadrage.
3. Le brouillon invité reste en V3 avec des champs optionnels, au lieu de la V4 du
   contrat V1.1 § 3.6. **Écart documenté.**
4. Le choix d'Épure n'écrit que `skin_id`. `effectiveLook` rend Épure en Clair, et
   l'ambiance Intemporel est conservée pour un retour.
5. L'interface multicollection n'apparaît que si `usableSkinsForOffer` renvoie les
   deux collections. Tant qu'Épure est fermée, le parcours actuel reste inchangé,
   hormis le plancher Intemporel 0,85, qui exige le rendu « marge Polaroid »
   (L2-B/C) avant d'être proposé dans l'outil.

## L2-A — réalisé

- `HeroCropStep.tsx` :
  - un sous-composant `HeroCropTool` par collection ; la propriété `collections` choisit
    entre l'outil simple (historique) et le double cadrage ;
  - mobile : deux onglets, le panneau inactif est masqué ;
  - Desktop, à partir de 60rem : deux cartes côte à côte, `BuilderScreen wide`
    (880 px) ;
  - Épure : fenêtre 941:1040 et plancher 0,86 ; fondu du bord bas si la photo est
    sous-remplie ; bande « Visible sur téléphone uniquement » (E2H, Desktop seulement) ;
  - prépositionnement : Intemporel centré, Épure en haut de la photo ;
  - « Réinitialiser » est propre à chaque outil ;
  - « Continuer » écrit les deux cadrages, y compris les prépositionnements jamais touchés ;
  - aucun aperçu du Hero.
- **Intemporel reste au plancher 1 dans l'outil** (`TOOL_PROFILES`) tant que le Hero
  Intemporel ne dessine pas la marge Polaroid (L2-B/C). Le modèle, le serveur et la base
  acceptent déjà 0,85. Il suffira de basculer `TOOL_PROFILES.intemporel` vers
  `HERO_CROP_PROFILES.intemporel` dans le même commit que ce rendu, et de mettre à jour
  les tests `slider min "1"`.
- `builderCollectionChoices(skin, actor)` (`collection-access.ts`) : les collections
  proposées, décidées côté serveur. Avec la liste d'acceptation vide, le résultat est
  `["intemporel"]` pour tous : parcours de production inchangé.
- Page authentifiée : `collections` est passé à T07. La garde `.skin` de `page.test.tsx`
  passe de 5 à 6 lectures, et cette lecture y est nommée.
- Parcours invité :
  - port local `cropsBySkin` ; omis, le cadrage Épure stocké est conservé ;
  - `GuestBuilderRuntime` relaie le cadrage ;
  - `completeGuestHeroReveal(…, { skinId, cropsBySkin })`.
- `hero-step.ts` : `writeHeroCollectionCrop`.
- i18n fr/en/es : 21 clés 13-L2.
- Tests : `HeroCropStep.double.test.tsx` (8), `collection-choices.test.ts` (4),
  `guest-hero-media.test.ts` (+5).

## Arbitrages Chef 13 (réception intermédiaire L2-F)

- Dézoom Intemporel et limite des photos plus étroites que la fenêtre : **validés**.
  Aucune nouvelle étude photographique.
- Brouillon invité V3 au lieu de V4 : **accepté sous réserve de démontrer** :
  - la compatibilité des anciens brouillons ;
  - la persistance des deux cadrages ;
  - la fiabilité du transfert vers l'espace authentifié.
  Preuves ci-dessous.

## Preuve de la dérogation V3

| Exigence | Preuve (tests) |
|---|---|
| Anciens brouillons compatibles | `guest-draft-crops-by-skin.test.ts` : un V3 historique reste valide, se lit comme Intemporel et se transfère sous sa forme historique. `guest-hero-media.test.ts` : un V3 historique est relu sans `cropsBySkin` et une révélation historique n'écrit pas de collection. Toute la suite `lib/guest-draft` reste verte. |
| Persistance des deux cadrages | `guest-hero-media.test.ts` : les deux cadrages sont relus après rechargement, et l'outil simple n'efface jamais le cadrage Épure. `HeroCropStep.double.test.tsx` : reprise, autosauvegarde, « Continuer ». |
| Fiabilité du transfert | TS : `buildTransferredContent` porte `cropsBySkin`, et la politique serveur autorise le contenu. SQL (`hero-crops-contract.sh` § 13-L2.2b, banc local) : un brouillon V3 historique et un V3 13-L2 transférés via `begin_guest_draft_transfer_v2` puis `commit_memorial_draft_edit_v1` sont stockés à l'identique, et la collection reste Intemporel ; le média du Hero est réellement réservé et référencé (banc : 2725 réussis, 0 échec). |

## L2-C1 — réalisé

- `HeroIntemporel` : géométrie avec le profil Intemporel. Sous le zoom 1, la photo
  reste en haut et la marge papier Polaroid (`HERO_INTEMPOREL_POLAROID_MARGIN_COLOR`
  `#FAEEDF`, mesurée dans les 4 masters) comble le bas, dans les 5 couches photo
  (fenêtre de base, Mobile clair et sombre, Desktop clair et sombre). Un zoom ≥ 1 n'a
  aucune marge : rendu historique.
- Outil de cadrage : Intemporel passe au plancher 0,85 (`TOOL_PROFILES = HERO_CROP_PROFILES`).
- Vignettes de l'espace famille (`lib/owner/load-tribute-photos.ts`) : profil de
  couverture inchangé (vignette pleine, sans marge). Choix délibéré.

## L2-C2 — réalisé

- `components/memorial/hero/HeroEpure.tsx` et `.module.css`, avec
  `config/hero-epure-tokens.ts`. Couches dans l'ordre :
  - papier ;
  - photo sous masque de luminance ;
  - Line Art ;
  - séparateur SVG ;
  - texte HTML.

  Les deux formats sont rendus et basculent en CSS à 960 px. Les longueurs sont en
  pixels de canevas, via `cqw`.
- E2H : un seul cadrage (`cropsBySkin.epure`, ou prépositionnement en haut). Le champ
  photo Desktop est la fenêtre mobile à 995 px de large (941 × 1040 → 995 × 1099,7) ;
  le canevas de 941 px en montre le haut. Sous le zoom 1, le bord bas se fond dans le
  papier (82 % → 100 %).
- Texte, positions dérivées des lignes de base du contrat :
  - Mobile : le bloc démarre à y 1148,5 et grandit vers le bas ;
  - Desktop : bas du bloc à y 558,9 (dernière ligne de base de la phrase 544), il
    grandit vers le haut ;
  - noms longs (`epureNameScale`) : nominal → 0,76 → 2 lignes → 0,68.
- 12 ressources déposées, sans renommage :
  - pour chacune, l'original dans `public/assets/hero/epure/runtime/` et la copie
    empreintée dans `public/assets/fingerprinted/` ;
  - déclarées dans `DECOR_FINGERPRINTS` ; le test d'empreintes compte 24 entrées ;
  - fichiers : papier et Line Art en AVIF + PNG de repli, masques PNG,
    séparateurs SVG.
- Registre :
  - `HeroEpure` ajouté à `RENDERER_KEYS` et `RENDERER_SKINS`, et en `hero.epure`
    dans `SECTION_RENDERERS` ;
  - ligne ajoutée au verrou `memorial-renderer-registry.lock.json` ;
  - nouvel adaptateur `adaptHeroEpure`.
- La garantie 5 tient toujours : Épure ne peut pas s'ouvrir tant que les autres
  rubriques n'ont pas leur renderer. Le test L1 n'accepte désormais que le Hero
  comme renderer Épure.
- **Dépendance** : la qualification visuelle du Hero Épure contre le master
  (planche P1) reste à faire avec les captures L2-Q. Les positions de texte sont
  calculées, pas encore mesurées sur capture.

## L2-C2 — contrôles

Reprise après l'interruption de quota (14/12) : les six commandes étaient vertes
(423 fichiers, 7657 tests passés, 2 ignorés). Deux directives eslint devenues
inutiles dans `HeroEpure.tsx` ont été retirées, puis les six commandes relancées :
toutes à 0. Commit `19451782e28da57a63d429b7f88aeabe66ab637a`.

## L2-B/C3 — réalisé

- `components/builder/HeroRevealStep.tsx` : nouvelles props `collections`,
  `initialSkin` et, en mode authentifié, `saveSkin` (`saveSkinAction` lié).
  - Deux collections offertes → T08 s'ouvre sur la **sélection** : titre,
    deux cartes égales en groupe radio, aucune présélection, pastilles (2 / 1),
    mentions « Clair et sombre » / « Clair », aucun prix, « Découvrir mon
    hommage » actif seulement après un choix. Rien n'est écrit.
  - **Révélation** : `HeroEpure` (aucun contrôle d'ambiance) ou `HeroIntemporel`
    (avec « Ambiance de votre hommage »). « Découvrir l'autre collection »
    bascule l'aperçu (état local). « Ajuster la photo » revient à T07 :
    `reopenPageD` (supprime seulement T07 et T08 ; photo et deux cadrages
    gardés) ou, en invité, `reopenGuestHeroFrom(…, "T07", …)`.
  - **Confirmation** « Continuer avec cette collection », chaque étape
    conditionnant la suivante : `saveSkin` → `saveSkinVariant` (Intemporel
    seulement ; Épure garde l'ambiance Intemporel stockée) → cadrage Épure
    prépositionné s'il n'existe pas → `commitPageE` → brouillon. Un conflit
    de collection arrête tout.
  - Révision d'un T08 déjà confirmé : ouverture directe sur la révélation de
    la collection stockée.
  - Une seule collection (cas actuel, Épure fermé) : écran historique
    inchangé (aucune sélection, aucune action de collection, libellé
    « Continuer avec cette ambiance », `completeReveal` à 2 arguments).
- Invité : `LocalHeroRevealPort.completeReveal(variant, rev, choice?)` et
  `reopenCrop?` ; `GuestBuilderRuntime` passe `collections`, `initialSkin`,
  relaie `{ skinId, cropsBySkin }` et met à jour la photo en mémoire.
- `app/builder/[memorialId]/page.tsx` : `collections`, `initialSkin`, `saveSkin`
  liés au mémorial autorisé. Garde `.skin` de `page.test.tsx` : 6 → 9, chaque
  nouvelle lecture vérifiée par expression exacte.
- Tests : `HeroRevealStep.collections.test.tsx` (13),
  `hero-step-reopen-crop.test.ts` (2), `page.test.tsx` (props et liaison
  `saveSkinAction`).
- Maquette PO de sélection toujours non reçue : composants Builder existants
  (cartes, groupe radio, `PrimaryButton`) ; à réaligner à réception.

## L2-D — réalisé

- `JourneyNavigation.collections` (route et invité) : les collections offertes,
  décidées côté serveur (`builderCollectionChoices`), transmises par
  `page.tsx` (`collectionActor` = propriétaire autorisé), `BuilderPreviewHost`
  et `GuestBuilderRuntime`.
- `ChangeStyleLink` (dans `BuilderScreenNav`, donc sur chaque écran) : offert
  seulement si les deux collections sont offertes, T08 fait et l'écran n'est
  pas T08. Ouvre T08 en révision (même garde et même vidange d'autosave que
  « Revoir »), marqué avec la rubrique en cours.
- `REVISION_SECTION_ALIASES.reveal = JOURNEY_SECTIONS` : le serveur (route et
  invité) accepte T08 marqué avec n'importe quelle rubrique réelle, pour y
  revenir après confirmation. Une rubrique inventée reste refusée.
- `HeroRevealStep` en révision de style : ouverture sur la collection
  stockée, essai local de l'autre, « Confirmer ce style » (même ordre
  d'écriture que L2-C3), « Annuler » → `journey.resume()` sans aucune écriture.
- Tests : `ChangeStyleLink.test.tsx` (5), 2 tests de révision dans
  `HeroRevealStep.collections.test.tsx`, table d'alias, garde `.skin` de
  `page.test.tsx` (`memorialSkinId` 2 → 3, expression exacte).
- Six commandes : toutes à 0 (426 fichiers, 7679 tests passés, 2 ignorés).

## L2-E — réalisé

- `app/builder/[memorialId]/comparison-actions.ts` —
  `loadMemorialComparisonAction(memorialId, collection)`, en lecture seule :
  - réautorisation ; la collection doit être offerte par le serveur et
    différente de celle stockée, sinon `unavailable` (valeur inconnue : rejet) ;
  - assemblage du brouillon enregistré avec l'autre collection (Épure en
    Clair, Intemporel avec l'ambiance stockée) ;
  - jamais de `publication`, aucune écriture.
- `BuilderPreviewHost` : prop `comparison` ; état local `compared` ;
  - « Voir avec l'autre collection », puis « Revenir à ma collection » et
    « Choisir cette collection » (`AdoptCollectionLink` → T08 en révision,
    retour vers l'aperçu) ;
  - avis « Comparaison privée : rien n'est enregistré ni publié. » ;
  - panneau de publication et « Changer l'ambiance » retirés pendant la
    comparaison ; fermer l'aperçu l'oublie.
- `page.tsx` : `offeredCollections` (partagé avec L2-D), `comparison`
  seulement si deux collections sont offertes. Aucun paramètre de route.
- Tests : `comparison-actions.test.ts` (6),
  `BuilderPreviewHost.comparison.test.tsx` (4), `page.test.tsx` (Épure fermé :
  Intemporel seul, aucune comparaison ; garde `memorialSkinId` 3 → 4).
- Dépendance : tant que les autres rubriques n'ont pas de renderer Épure
  (L3+), l'assemblage Épure complet répond `unavailable`. Le mécanisme est
  qualifié ; le rendu Épure complet dépend des lots artistiques futurs.
- Six commandes : toutes à 0 (428 fichiers, 7690 tests passés, 2 ignorés).

## L2-Q — réalisé

- Banc base de données local : 2725 réussis, 0 échec (`dbtest_run4`).
- Captures mobile 390 et Desktop 1440 (facteur 2), depuis une copie jetable
  (`git archive HEAD`) et une page de capture de développement qui passe
  les deux collections aux composants : **aucune protection modifiée, même
  dans la copie**. Photo témoin du PO, jamais déposée dans le dépôt.
  Fichiers : l'archive `HERITAGE_13-L2_ARCHIVE.zip` remise au QG (hors dépôt : les captures portent la photo témoin du PO).
- Qualification du Hero Épure contre la planche P1 (master / runtime /
  superposition 50/50) :
  - Mobile : nom, dates, séparateur, phrase et Line Art concordent ;
  - Desktop : la police réelle (Playfair Display 500) est environ 6 % plus
    large que la boîte d'encre du master ; même « Élise Martin » passait
    sur deux lignes. Corrigé selon l'ordre du contrat (« tailles à valider
    avec la police réelle à l'intégration ») : `fitEpureNameScale`
    (1 ligne au nominal → réduction continue jusqu'à 0,76 → 2 lignes →
    0,68 → 3e ligne exceptionnelle), mesuré dans le navigateur sur le
    format affiché. « Jean Dupont » tient sur une ligne à 0,94 ; la ligne
    de base coïncide avec le master. Estimation par nombre de caractères
    conservée pour le rendu serveur et les tests.
  - Tests : `config/hero-epure-name-fit.test.ts` (4).
- Six commandes : toutes à 0 (429 fichiers, 7694 tests passés, 2 ignorés).

## L2-R1 — réalisé (mission 13-L2-R1, depuis `8a08b94`)

- **Sélecteur des collections** — la maquette validée sert de référence
  artistique ; elle n'est pas intégrée telle quelle. Chaque carte existante
  reçoit en tête une illustration recadrée dans le décor Studio de sa
  collection (pixels repris à l'identique) :
  - Intemporel : bande basse de `hero-runtime-light-mobile.png` (papier
    ancien, feuillages, sceau de cire) ;
  - Épure : papier blanc texturé + Line Art mobile composés (branche bleu
    pétrole et terracotta, colombe).
  - Ressources ajoutées (ajout seul) : `public/assets/builder/collections/
    collection-card-{intemporel,epure}.{avif,jpg}` et leurs copies
    empreintées ; `DECOR_FINGERPRINTS` passe de 24 à 28 entrées.
  - Égalité visuelle : même cadre (941/360 en mobile, 941/420 à partir de
    40rem), mêmes hauteurs de carte mesurées (300 px mobile, 323 px Desktop).
  - Inchangés : textes, indicateurs, bouton « Découvrir mon hommage »
    désactivé tant que rien n'est choisi, aucune présélection, aucun Hero
    personnalisé dévoilé. Clic sur l'illustration = choix de la carte.
- **« Choisir cette collection » depuis la comparaison** — T08 s'ouvre
  directement sur la collection que la famille vient de découvrir
  (`&collection=<id>`). Claim d'affichage seul, validé côté serveur :
  uniquement la révision de T08 ouverte depuis l'aperçu, uniquement l'AUTRE
  collection offerte ; ignoré avant la première confirmation de T08 et avec
  une seule collection. Confirmation explicite (« Confirmer ce style »),
  « Annuler » sans écriture et protections inchangés.
- Périmètre gelé respecté : Masters, Heroes, double cadrage, limites de
  dézoom et persistance non modifiés. Protections Épure inchangées
  (`openToFamilies: false`, `COLLECTION_ACCEPTANCE_OWNER_IDS = []`).
- Tests : 5 cas T08 (`HeroRevealStep.collections.test.tsx`), 2 cas
  `AdoptCollectionLink` (`ChangeStyleLink.test.tsx`), garde serveur
  (`page.test.tsx`), empreintes (28).
- Six commandes : toutes à 0 (429 fichiers, 7705 tests passés, 2 ignorés).
- Captures R1 (mobile 390 / Desktop 1440, facteur 2, 0 erreur console) et
  l'archive `HERITAGE_13-L2_ARCHIVE.zip` remise au QG (hors dépôt : les captures portent la photo témoin du PO).

## L2-I — intégration (mission 13-L2-I)

- `origin/main` à `1e4d22a8d912e05b2c043620280e757ac5d52f5d` (PR #161, Chef 14
  HH1 T1-D) fusionnée dans la branche L2 par un commit de fusion : aucun
  historique réécrit, les SHA L2 validés restent inchangés.
- Aucun fichier commun entre L2 et les travaux arrivés sur main depuis
  `2e3767d`.
- Migrations : la base L2 en comptait 87 (= Supabase B, clôture SYNC-02).
  Main en compte 88 (`20261214110000_chef14_t1_hh1_foundation`, schéma
  `heritage_hh1` + déclencheurs sur `entitlements`). L2 ajoute la 89e,
  `20261215090000_chef13_l2_hero_crops_by_skin`, ordonnée après ; elle ne
  remplace que `public.check_post_publication_content_v1`, que la migration
  Chef 14 ne touche pas. Banc local (toutes les migrations dans l'ordre) :
  2725 réussis, 0 échec.
- Six commandes sur la fusion : toutes à 0 (430 fichiers, 7707 tests passés,
  8 ignorés).
- Rapport final L2 + addendum R1 versés dans `docs/chef13-l2-rapport-final.md`.

## L2-II — fusion (mission 13-L2-II)

- PR #162 fusionnée dans main : `d67bd13a6982cbb8a478a26341a91a7fc66a127e`
  (`[skip netlify]`, production Netlify inchangée).
- Migration 89 installée sur Supabase B par le Chef 13 (SQL Editor, paquet
  00/01/99/R1) ; aucune action distante d'Opus.

## L3 — finalisation du Hero Épure (mission 13-L3)

Branche locale `opus/chef13-l3-hero-epure`, depuis `origin/main` `d67bd13`.
Inventaire ciblé du Hero Épure V1.1 contre les Masters, puis correction des
seuls écarts (aucune refonte, aucun choix artistique rouvert, recadrage et
limites de dézoom inchangés). Aucune migration nécessaire.

Écarts corrigés (unités canvas 941×1672 / 1672×941) :

| Écart constaté | Avant | Après | Master |
|---|---|---|---|
| Encre des dates « 1948 – 2023 », Mobile | 364 | 338,1 | 338 |
| Encre des dates, Desktop | 374 (0,22 em conservé) | 375,4 | 374 |
| Desktop sans phrase : séparateur | 511–559 | 425–473 | 425–473 |
| Mobile, nom 3 lignes + phrase 2 lignes : bas | 1723 (rogné) | 1670,8 | ≤ 1672 |
| Desktop, même cas : haut | −5,6 (rogné) | 17,8 | ≥ 0 |
| Mobile, nom 2 lignes + phrase 2 lignes : bas | hors budget | 1636,5 | budget 1632 / canvas 1672 |
| Images de décor téléchargées | 8 | 6 | — |
| `<h1>` | lecture multiple du texte dessiné | un seul `<h1>` (copie accessible unique) | D3 |

- Phrase : réduction par pas de 0,01 jusqu'à 0,85 (contrat
  `shrinkIfBudgetExceeded`) ; si le bloc sort encore du canvas, garde-fou
  jusqu'à 0,60 (`data-hero-epure-phrase-scale`). Mesure faite après l'ajustement
  du nom, dans le même `useLayoutEffect`.
- Le format masqué (papier, Line Art) n'est plus téléchargé : `<source>`
  media inverse pointant un pixel transparent.
- Texte dessiné `aria-hidden` ; nom, dates et phrase exposés une seule fois.
- Fichiers : `config/hero-epure-tokens.ts`,
  `components/memorial/hero/HeroEpure.tsx`, `HeroEpure.module.css`,
  `HeroEpure.test.tsx` (11 tests).
- Vérification visuelle : rendu réel par `assembleMemorial` →
  `MemorialAssembly` (chaîne commune aperçu privé / page publique), révélation,
  double cadrage, Intemporel clair et sombre (non-régression), 390 et 1440 px,
  0 erreur console, 1 `<h1>` par page. Planches Master | runtime | superposition :
  séparateur, cœur et dates superposés aux Masters ; nom plus large en Playfair
  réelle (écart connu L2-Q, absorbé par l'ajustement) ; tiret des dates Desktop
  légèrement plus court que le Master (glyphe « – » d'Inter, non modifié).
- Six commandes AGENTS.md : toutes à 0 (430 fichiers, 7712 tests passés,
  8 ignorés ; lint 0 erreur, 3 avertissements préexistants hors Hero).

## L3-I — intégration (mission Chef 13, réception L3)

- SHA L3 validé par le Chef 13 : `6c2cb9fb7612098357842baa91893539128c5941`.
- Contrôle responsive par la chaîne réelle `assembleMemorial` →
  `MemorialAssembly`, 3 cas (standard, sans phrase, nom long + phrase de
  40 caractères) :

| Largeur | Format affiché | Canvas (px) | Débordement horizontal page | Texte hors canvas | Échelle phrase (nom long) | Décors papier / Line Art |
|---|---|---|---|---|---|---|
| 768 | mobile | 768×1365 | 0 | 0 | 0,85 | mobile seuls |
| 959 | mobile | 959×1704 | 0 | 0 | 0,85 | mobile seuls |
| 960 | desktop | 960×540 | 0 | 0 | 1 | desktop seuls |
| 1280 | desktop | 1280×720 | 0 | 0 | 1 | desktop seuls |

  Bascule nette entre 959 et 960 px ; un seul `<h1>` et 0 erreur console sur
  les 12 rendus.
- `origin/main` inchangé depuis `d67bd13` : aucune intégration de main
  nécessaire.

## L3 — fusion

- PR #163 fusionnée dans main : `217d1e9f1a1c7e9cdd76889eea123a74f303f300`
  (`[skip netlify]`, 4 contrôles CI verts, SHA de tête épinglé `4b36a24`).

## Ouverture d'Épure — décision PO du 2026-12-15

La PO demande qu'il n'y ait aucun verrou sur le parcours du builder, quelles
que soient les rubriques (le builder est en construction, non ouvert au
public).

- `COLLECTIONS.epure.openToFamilies = true` (`config/skins.ts`) : Épure est
  proposée à toutes les familles, invitées comme connectées, à la sélection
  T08, au double cadrage, à l'activation (HH1, droit authentifié), à la cible
  `skin` et à la (re)publication. Aucun autre verrou applicatif : tout passe
  par `canUseCollection`. Côté SQL, rien ne fermait Épure ; aucune migration.
- La liste des comptes de recette reste vide et ne sert plus (aucune
  collection fermée).
- Garantie 5 du contrat V1.1 (« une collection ne s'ouvre que si toutes ses
  rubriques ont un renderer ») : Épure en est exemptée par décision PO ; la
  garantie reste appliquée à toute autre collection. Conséquence connue :
  tant que L4+ n'a pas livré les autres rubriques Épure, un mémorial Épure
  n'affiche que le Hero, et la comparaison complète dans l'aperçu privé
  répond `unavailable`.
- Tests adaptés à la nouvelle règle (aucun supprimé ni désactivé) :
  modèle et contrôle d'accès, garantie 5, cible `skin`, republication,
  activation HH1 et droit authentifié, `builderCollectionChoices`,
  `saveSkinAction`, page builder, builder invité (passage par la sélection).
- Six commandes AGENTS.md : toutes à 0 (430 fichiers, 7712 tests réussis,
  8 ignorés).

## L4 — rubriques éditoriales Épure (mission 13-L4)

Base `8d103eb` (main). Branche locale `opus/chef13-l4-rubriques-editoriales-epure`.
Aucun push, aucune PR, aucun déploiement Netlify, rien sur Supabase.

Quatre renderers Épure dédiés, branchés sur le même registre, les mêmes
adaptateurs et le même modèle de données qu'Intemporel V2. Les deux
collections reçoivent les mêmes props. Les tests le vérifient : chaque
adaptateur refuse le skin de l'autre collection, et l'assemblage choisit le
renderer Épure.

| Rubrique | Commit | Renderer |
|---|---|---|
| Avis de décès | `7707de6` | `DeathNoticeEpure` |
| Cérémonie | `e20780e` | `CeremonyEpure` |
| Récit de vie + Traditions et repères | `8f794d1` | `RecitDeVieEpure`, `TraditionsEpure` |

### Moteur commun

- `EpurePaper` (`components/memorial/epure/`) assemble le papier de chaque
  rubrique : haut de format, raccord en fondu, tuile de grain répétée.
  L'échelle est `--u` (pixel de toile). Le passage Mobile → Desktop se fait à
  1024 px de conteneur ; le Desktop est plafonné à 1448 px.
- Les géométries mesurées sur les Masters sont exposées en variables CSS.
  Les métriques EB Garamond donnent des marges en ligne de base
  (`epure-text.tsx`).
- `noiseAlpha` est un jeton par format, valant 0,22 par défaut. Le Récit, sur
  papier sombre, le met à 0, car le bruit en lumière douce éclaircissait le
  prolongement d'environ 7 niveaux. Le raccord est désormais à moins d'un
  niveau.
- Sur Desktop, les intitulés en capitales resserrent leur interlettrage avant
  de passer à la ligne, comme sur le Master (`useEpureLabelTracking`).
- Les retours à la ligne saisis par la famille sont conservés, comme en V2.

### Contenu dynamique

- Avis : 0 à 5 précisions, texte long.
- Cérémonie : 0 à N moments, adresse et informations pratiques optionnelles.
- Récit : 1 à 3 chapitres, textes longs.
- Traditions : 1 à N entrées, titre facultatif.

Les rubriques sont en FR, EN et ES et reprennent les clés i18n V2. Aucun
nouveau verrou artistique.

### Assets

Ajout seul, sous `public/assets/{death-notice,ceremony,life-story,traditions}/epure/v1/`.
Un test vérifie, pour chaque chemin des jetons, que le fichier existe et que
le préfixe SHA-256 de son contenu correspond.

### Captures réelles

52 captures en 390 et 1440 px :
- Masters en FR, EN et ES ;
- cas limites de chaque rubrique ;
- parcours complet en Épure ;
- non-régression Intemporel Light et Dark.

Aucune erreur console, aucun débordement horizontal, aucun échec
d'assemblage.

### Écarts connus

- Un nom très long passe sur 4 lignes à 390 px, car le plancher de 34 px
  l'emporte.
- Un Avis sans annonce ne s'affiche pas (règle A03 existante, inchangée).
- La Cérémonie accepte une coupure à un trait d'union, ce que son contrat
  autorise.
- L'élision i18n « de Élise » du Récit est hors périmètre ; elle est déjà
  notée au contrat C08.
- Les autres rubriques Épure (offrandes, galerie, contributions, vidéo)
  relèvent de L5 et ne sont pas engagées. Un mémorial Épure les omet donc
  encore, et la comparaison complète dans l'aperçu privé répond toujours
  `unavailable`.

### Contrôles

Les six commandes AGENTS.md sortent à 0 avant chaque commit. État final :
437 fichiers de tests, 7748 tests réussis, 8 ignorés.

## L4 — intégration et fusion

- PR #165 ouverte au SHA de tête `0f0e585f6d96166acbb7c730aa563ef44cd0ce4f`.
  Ses quatre contrôles CI sont verts : Build (Node 24, parité Netlify),
  Assets deletion guard, Lint · Test · Types, PostgreSQL jetable · Security
  V1.
- Aucune migration SQL n'est nécessaire : aucun fichier sous `supabase/`
  n'est modifié.
- Fusionnée sur GO Chef 13, épinglée au SHA de tête. Commit de fusion
  `[skip netlify]` : `3411465527a8e2d234752b8047a2f000d994208c`.
- Aucun déploiement automatique : le déploiement de production Netlify
  reste verrouillé sur `6b1eac4242ed7c8a9e29b2c6` (commit `2e3767d`,
  13/12). Aucune intervention Supabase.
- Référence du prochain déploiement manuel, sous autorité PO : `main` @
  `3411465527a8e2d234752b8047a2f000d994208c`.

## L5 — dernières rubriques Épure (mission 13-L5)

Branche locale `opus/chef13-l5-rubriques-epure`, ouverte depuis main
`3411465`. Main `7a8c143` (corrections L4-R, PR #166) y est fusionnée
(`abbdf61`), sans refaire les corrections Codex. Aucun push, aucune PR,
aucun déploiement Netlify, rien sur Supabase.

Un seul moteur par rubrique pour les deux collections. Les deux habits
partagent la clé de rendu, l'adaptateur, les droits, les lectures signées et
les règles de pagination. L'Épure n'est qu'un habit (`collection: "epure"`).
Les renderers sont déclarés publics dans la projection de publication, et un
test anti-R01 l'impose pour chaque renderer du registre (`b33e3e0`).

| Rubrique | Commit | Renderer partagé |
|---|---|---|
| Vidéo hommage | `c590f6f` | `VideoHommageV1Section` |
| Offrandes | `1bec7ba` | `SymbolicOfferingsV1` |
| Contributions | `0c5cb64` | `ContributionsV1Section` |
| Galerie, Album, Visionneuse + empilement | `9058db8` | `GalleryIntemporel` (moteur A13) |

### Règles fonctionnelles

- Galerie : six photos visibles et « Voir plus » dès la septième, par la
  règle native A13 (G2…G6, puis Signature 7+). L'Épure est une matière
  seule : la géométrie et les empreintes A13 sont inchangées.
- Contributions Épure : quatre visibles et « Voir tous les messages » dès
  la cinquième. L'Intemporel garde sa règle existante (dès quatre). Sur
  Desktop Épure, le texte est tronqué par « … » et la carte entière ouvre la
  lecture (Master C09).
- Vidéo : la clé, les lectures signées, le « Voir plus » et les droits sont
  inchangés. Les contrats VID et commerciaux en vigueur ne sont pas touchés.

### Empilement (recouvrement des boutons)

Le correctif ne touche pas au moteur de navigation. Une bande de sécurité
est ajoutée dans la section elle-même, sous le dernier bouton, selon le seuil
C09 §5.

| Contrôle | Seuil | Mesuré |
|---|---|---|
| Galerie Desktop 1024–1920 | ≥ 64 px | 64,7–67 px |
| Galerie Mobile 360–430 | ≥ 50 px | 51,5–52 px |

Les trois habits ont été mesurés : Épure, Intemporel Light et Intemporel
Dark. La bande Mobile est calculée sur la géométrie réelle du CTA.
Contributions Épure Desktop reçoit aussi sa bande. Offrandes et Vidéo
avaient déjà au moins 78 px.

Deux défauts du deck préexistants ont été corrigés :
- Sous le `scale()` d'une carte recouverte, la Galerie mesurait sa largeur
  visuelle. À 1024 px, elle lisait 1002 et basculait en famille Tablet.
  Elle lit désormais la largeur de mise en page (`layoutWidth`).
- Le masque de titre levait une erreur sous transformation, ce qui
  laissait la Galerie en attente à 1280 et 1440 px dans le deck.

Contrôle réel dans le navigateur, à 360, 390, 430, 1024, 1280, 1440 et
1920 px :
- défilement réel jusqu'à l'entrée de la carte suivante ;
- bouton découvert à l'entrée ;
- course libre ≥ 55 px Mobile et ≥ 67 px Desktop ;
- clic souris réel et focus clavier sur le bouton.

### Assets

Ajout seul, nommés `<sha256>-<nom>` et vérifiés par `config/epure-assets.test.ts`,
sous :
- `public/assets/video-hommage/epure/v1/` (paquet C09) ;
- `public/assets/offrandes/epure/v1/` (paquet C09) ;
- `public/assets/contributions/epure/v1/` (paquet C09) ;
- `public/assets/gallery/epure/v1/` (paquet C08 : 9 fichiers).

### Captures réelles

Une centaine de captures, à 390 et 1440 px pour les quatre rubriques :
- Épure en FR, EN et ES ;
- non-régression Intemporel Light et Dark ;
- Galerie 4 et 7+ ;
- Album et Visionneuse ;
- Contributions 0, 2, 4 et 5+, lecture, album et aperçu Builder ;
- mesures d'empilement.

Aucune erreur console, aucun débordement horizontal. Un mémorial Épure
assemble désormais les quatre rubriques. La comparaison complète dans
l'aperçu privé n'est donc plus limitée par l'absence de renderers Épure.

### Contrôles

Les six commandes AGENTS.md sortent à 0 avant chaque commit. État à
`9058db8` : 443 fichiers de tests, 7777 tests réussis, 8 ignorés.

## Point de reprise

L5 est terminée en local sur `opus/chef13-l5-rubriques-epure`. Toutes les
rubriques sont disponibles en Épure : Hero, Avis, Cérémonie, Récit,
Traditions, Galerie, Offrandes, Contributions et Vidéo. Rien n'est poussé,
fusionné ni déployé. L'intégration GitHub attend un GO Chef 13.

## Restant (dépendances)

- Intégration GitHub (push, PR, CI) puis fusion : sur GO Chef 13.
- Déploiement manuel de production : sous autorité PO.
