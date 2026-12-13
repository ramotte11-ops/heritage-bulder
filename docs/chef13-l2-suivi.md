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
| L2-F Modèle, validations, migration additive, action `saveSkinAction` | **commité** | voir `git log` (« 13-L2-F ») |
| L2-A Double cadrage | **en cours, non commité** — voir « Point de reprise » | — |
| L2-B/C Sélection + révélation (Hero Épure) | à faire | — |
| L2-D/E Changer de style + comparaison aperçu privé | à faire | — |
| L2-Q Contrôles, captures, rapport final | à faire | — |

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

## Point de reprise (L2-A, non commité)

Le travail L2-A en cours est conservé dans `git stash` (« 13-L2-A en cours ») et dans
le patch `/tmp/claude-0/s/001364922684/scratchpad/l2/L2A_wip.patch` (scratchpad, non durable). Il contient :
- `HeroCropStep.tsx` réécrit (sous-composant `HeroCropTool` par collection ;
  `collections` en propriété ; onglets mobile / cartes Desktop ; bande « Visible sur
  téléphone uniquement » ; écriture des deux cadrages à « Continuer ») ;
- `BuilderScreen` : propriété `wide` (880 px à partir de 60rem) ;
- `hero-step.ts` : `writeHeroCollectionCrop` ;
- `local-photo.ts` et `guest-hero-media.ts` : `cropsBySkin` dans le port local
  (omis = conservé), `completeGuestHeroReveal(…, { skinId, cropsBySkin })` ;
- i18n fr/en/es : 21 clés 13-L2 (cadrage, sélection, révélation, style, comparaison).

Pour reprendre : `git stash pop`. Il reste ensuite à :
1. ajouter au CSS de `HeroCropStep.module.css` les classes `tool`, `tabs`, `tab`,
   `tools`, `card`, `cardTitle`, `imageLayer`, `cropWindowEpure`, `phoneOnlyBand`
   (onglets masqués et cartes côte à côte à partir de 60rem ; panneau inactif masqué
   en dessous ; bande visible seulement à partir de 60rem) ;
2. relayer `cropsBySkin` dans `GuestBuilderRuntime.tsx` (`saveCrop` / `completeCrop`,
   `heroPhotoRef`) ;
3. passer `collections` depuis `app/builder/[memorialId]/page.tsx` (cas `crop`),
   via `usableSkinsForOffer` filtré aux collections ;
4. mettre à jour `HeroCropStep.test.tsx` (le curseur min passe de 1 à 0,85 ;
   « Réinitialiser » est maintenant dans l'outil) et ajouter des tests du double cadrage ;
5. NE PAS proposer 0,85 en Intemporel avant le rendu « marge Polaroid »
   (L2-B/C) : soit les deux dans le même commit, soit garder le profil historique
   pour l'outil simple d'ici là.

## Restant après L2-A

- L2-B/C :
  - composant `HeroEpure` (ressources V1.1 FINAL dans `/tmp/claude-0/s/001364922684/scratchpad/l2/epure_hero/`,
    copie dans `public/assets/fingerprinted/` et déclaration dans `DECOR_FINGERPRINTS`) ;
  - clé de rendu, adaptateur et ligne du lock de registre ;
  - marge Polaroid Intemporel dans les 4 variantes ;
  - phase de sélection dans la révélation ;
  - « Découvrir l'autre collection », « Ajuster la photo », confirmation (`saveSkinAction` →
    variante si Intemporel → contenu + T08).
- L2-D/E :
  - « Changer de style » (révision de la révélation avec retour ; annulation sans écriture) ;
  - comparaison dans l'aperçu privé (rien n'est enregistré).
- L2-Q :
  - six commandes et banc base de données ;
  - captures mobile 390 et Desktop 1440 (copie de travail avec Épure ouverte
    localement, jamais commitée) ;
  - rapport final unique.
