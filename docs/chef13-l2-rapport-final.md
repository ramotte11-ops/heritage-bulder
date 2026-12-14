<!-- 13-L2-I — rapport final L2 et addendum R1, conservés dans le dépôt pour la reprise.
     Les captures citées sont dans l'archive HERITAGE_13-L2_ARCHIVE.zip remise au QG. -->

# Rapport final — Mission 13-L2 : intégration du parcours multicollection

À l'attention de Chef 13 — HERITAGE HOMMAGE
Établi par Opus, le 14/12/2026. Travaux exclusivement locaux.

## 1. Références

| Élément | Valeur |
|---|---|
| SHA de départ (référence GitHub) | `2e3767dd76af1118718902e6148740ddecbcf136` |
| SHA final | `8a08b94bc3115b6db86b1b67c96d4f1b15557a73` |
| Branche | `opus/chef13-l2-parcours-multicollection` (locale, sans amont, jamais poussée) |
| Worktree | `/home/user/heritage-l2`, arbre propre (aucune modification non commitée) |
| Dépôt principal | `/home/user/heritage-bulder`, branche L1 `opus/chef13-l1-multicollection-foundation` intacte |

### Commits locaux (8, un par sous-lot)

| Sous-lot | Commit |
|---|---|
| L2-F — modèle, planchers, migration additive | `0ff59f0d1793d06ff3b6e7f623207da4f5af5069` |
| L2-A — double cadrage (T07) | `6018983e596f9f1be4bee17668a8557d9d0c521f` |
| L2-C1 — marge Polaroid Intemporel, preuve V3 | `cc54521b04f9344e363635fbf508422b7632e3cb` |
| L2-C2 — Hero Épure Light V1.1 FINAL | `19451782e28da57a63d429b7f88aeabe66ab637a` |
| L2-B/C3 — sélection et révélation (T08) | `fbdd8baf508b889b6ad41e90e929e8526d91d99b` |
| L2-D — « Changer de style » | `2c6cf3a7d2237d72c46a45b083b1e3ac6eda3076` |
| L2-E — comparaison dans l'aperçu privé | `e36250abde2953c0c628e65895bf7f24b14634b9` |
| L2-Q — calibration du nom Épure, suivi final | `8a08b94bc3115b6db86b1b67c96d4f1b15557a73` |

## 2. Reprise après l'interruption de quota

- Worktree et commits L2-F, L2-A, L2-C1 vérifiés ; aucun travail perdu.
- L2-C2 était appliqué mais non commité. Les six contrôles interrompus
  s'étaient terminés à 0 (423 fichiers, 7657 tests).
- Deux directives eslint devenues inutiles ont été retirées. Les six
  contrôles ont été relancés (tous à 0), puis L2-C2 a été commité.
- Aucun travail validé n'a été refait.

## 3. Travaux réalisés

### A — Double cadrage (T07)

- Une seule importation, deux cadrages indépendants et enregistrés :
  `hero.photo.crop` pour Intemporel, `hero.photo.cropsBySkin.epure` pour Épure.
- Desktop : 2 cartes. Mobile : 2 onglets.
- Prépositionnement automatique.
- Planchers : Intemporel 0,85, Épure 0,86 (E2H).
- Bande « Visible sur téléphone uniquement » sur l'outil Desktop seulement.
- Aucun aperçu du Hero pendant le cadrage.
- Persistance complète, invité inclus.

### B — Sélection (T08, première phase)

- Titre : « Quelle atmosphère souhaitez-vous donner à son hommage ? ».
- Deux cartes égales, sans présélection et sans prix, avec les textes de la
  mission, les mentions « Clair et sombre » (2 pastilles) et « Clair »
  (1 pastille).
- Action « Découvrir mon hommage », active seulement après un choix ; elle
  n'écrit rien.

### C — Révélation

- Hero Épure réel (`HeroEpure`), sans contrôle d'ambiance.
- Hero Intemporel avec « Ambiance de votre hommage ».
- « Découvrir l'autre collection ».
- « Ajuster la photo » : retour à T07, les deux cadrages sont conservés.
- Confirmation « Continuer avec cette collection ». Les écritures se font
  dans cet ordre, chacune conditionnant la suivante :
  1. la collection ;
  2. l'ambiance (Intemporel seulement ; Épure conserve l'ambiance stockée) ;
  3. le cadrage Épure prépositionné, s'il n'existe pas ;
  4. T08.
- Marge Polaroid Intemporel (`#FAEEDF`, mesurée dans les 4 masters) sous le
  zoom 1, dans les 4 variantes.

### D — « Changer de style »

- Offert sur chaque écran une fois T08 fait, et seulement si le serveur offre
  les deux collections.
- Ouvre T08 en révision, marqué avec la rubrique en cours ; l'alias serveur
  `reveal` accepte toute rubrique réelle et refuse une rubrique inventée.
- L'essai de l'autre collection reste local.
- « Confirmer ce style » écrit dans l'ordre ci-dessus.
- « Annuler » revient en arrière sans aucune écriture.
- Saisies et cadrages conservés.

### E — Comparaison depuis « Voir mon hommage »

- Action serveur `loadMemorialComparisonAction`, en lecture seule :
  - réautorisée ;
  - la collection doit être offerte par le serveur et différente de celle
    stockée ;
  - aucune écriture, aucune `publication`.
- Dans l'aperçu privé uniquement :
  - « Voir avec l'autre collection », « Revenir à ma collection » et « Choisir
    cette collection » (qui mène à T08 pour confirmer) ;
  - avis « Comparaison privée : rien n'est enregistré ni publié. » ;
  - panneau de publication retiré pendant la comparaison.
- Aucun paramètre de route publique (arbitrage 5).

### F — Persistance et sécurité

- Un seul modèle, données additives.
- Planchers revérifiés côté serveur (`invalid_photo_crop`).
- Cible d'autorisation `hero.photo.cropsBySkin` (49 cibles), modifiable après
  publication comme `crop`.
- Protections L1 inchangées.
- Brouillon invité maintenu en V3 (dérogation acceptée) ; la preuve est
  détaillée en section 8.

### Calibration Épure (L2-Q)

- La police réelle est environ 6 % plus large que la boîte d'encre du master :
  « Jean Dupont » passait sur deux lignes en Desktop.
- `fitEpureNameScale` applique l'ordre du contrat, mesuré dans le navigateur :
  1. une ligne à la taille nominale ;
  2. réduction continue jusqu'à 0,76 ;
  3. deux lignes ;
  4. réduction jusqu'à 0,68 ;
  5. troisième ligne exceptionnelle.
- Résultat : une ligne à 0,94, ligne de base alignée sur le master.

## 4. Fichiers modifiés

98 fichiers (47 ajoutés, 51 modifiés, aucun supprimé), +4834 / −271 lignes.

- **Code**
  - `app/builder/[memorialId]/` : `page.tsx`, `hero-reveal-actions.ts`,
    `comparison-actions.ts`.
  - `components/builder/` : `HeroCropStep`, `HeroRevealStep`, `BuilderScreen`,
    `journey/` (`JourneyEntry`, `BuilderScreenNav`, `journey-context`),
    `guest/` (`GuestBuilderRuntime`, `GuestJourneyProvider`),
    `preview/BuilderPreviewHost`.
  - `components/memorial/` : `hero/HeroEpure` (nouveau), `hero/HeroIntemporel`,
    `assembly/renderer-registry`.
  - `config/` : `hero-epure-tokens`, `hero-intemporel-tokens`,
    `decor-fingerprints`, `memorial-section-renderers` et son verrou JSON.
  - `lib/memorial/` : `hero`, `hero-crop-geometry`, `edit-authorization`,
    `persist-edit`, `collection-access`, `assembly/renderer-adapters`.
  - `lib/builder/guided-flow/` : `hero-step`, `journey`.
  - `lib/guest-draft/` : `guest-draft-v3`, `guest-draft-transfer`,
    `guest-transfer-plan`, `guest-hero-media`.
  - Autres : `lib/media/local-photo`, `lib/i18n/` (21 clés, fr/en/es),
    `types/hero.ts`.
- **Ressources**
  - 24 fichiers ajoutés sous `public/assets/` : 12 originaux dans
    `hero/epure/runtime/` et leurs 12 copies empreintées dans `fingerprinted/`.
  - Aucune ressource supprimée ni remplacée.
- **SQL et banc** : migration, rollback, pré/postflight (section 5),
  `scripts/db/hero-crops-contract.sh`, `scripts/db/test-local.sh`.
- **Suivi** : `docs/chef13-l2-suivi.md`.
- **Tests** : 13 fichiers de test ajoutés, 10 adaptés.

La liste exacte s'obtient avec
`git diff --name-status 2e3767dd76af..8a08b94bc311` dans le worktree.

## 5. Migration (préparée localement, jamais appliquée à distance)

| Fichier | SHA-256 |
|---|---|
| `supabase/migrations/20261215090000_chef13_l2_hero_crops_by_skin.sql` | `7af18771d00c0327e541555c069afc839a84273e48ef9fc794d8445f0e4aff39` |
| `supabase/rollbacks/20261215090000_chef13_l2_hero_crops_by_skin.down.sql` | `7b17fa6b88e027b6eb2d15a38e8beda156491750b5efd8cd0a1707b36a9de166` |
| `supabase/verifications/chef13_l2_preflight.sql` | `6293d6ff77ca28ac4613f92d25aed5cc7a36b9f0cc27413c0d0296756c438cde` |
| `supabase/verifications/chef13_l2_postflight.sql` | `11b2a82197858f127be8a81c2015f25add501c226d4e57636b1234a36a7cca01` |
| `scripts/db/hero-crops-contract.sh` (recalculé) | `7a78c2b3fa44bc87632478eae1cc05894fd39736133f20184f1d9eed98e5e009` |

- Effet : `check_post_publication_content_v1` accepte
  `hero.photo.cropsBySkin`, de façon additive.
- prosrc md5 : `ec88e4ac776afc29385bfff969930c1e` (11-D) →
  `84ad6b6d3843f796997c5f01e6609447`.
- Migrations existantes : aucune éditée ni supprimée.

## 6. Tests et contrôles

| Contrôle | Résultat (dernière exécution, sur `8a08b94`) |
|---|---|
| `npm ci` | 0 |
| `npm run lint` | 0 (avertissements préexistants seulement : `flow-state.test.ts`, `album-mobile-layout.ts`) |
| `npm test` | 0 — 429 fichiers, 7694 réussis, 2 ignorés |
| `npx next typegen` | 0 |
| `npx tsc --noEmit` | 0 |
| `npm run build` | 0 |
| Banc base de données local (`scripts/db/test-local.sh`) | 2725 réussis, 0 échec |

- Les six contrôles ont été passés à 0 avant chacun des 8 commits.
- Tests L2 ajoutés :
  - géométrie et planchers (37) ;
  - brouillon invité (13) ;
  - double cadrage (8) ;
  - sélection, révélation et révision de style (15) ;
  - `ChangeStyleLink` (5) ;
  - comparaison serveur (6) et hôte (4) ;
  - `HeroEpure` (6) et son adaptateur (4) ;
  - moteur de nom (4) ;
  - ainsi que des compléments dans les tests existants.

## 7. Captures

Mobile 390 et Desktop 1440, facteur 2, avec la photo témoin du PO. Fichiers
dans l'archive `HERITAGE_13-L2_ARCHIVE.zip` remise au QG (hors dépôt : les captures portent la photo témoin du PO), dossier `L2/` :

1. `01_double_cadrage` (Desktop 2 cartes ; Mobile onglet Intemporel et
   `01b` onglet Épure) ;
2. `02_selection` ;
3. `03_revelation_epure` ;
4. `04_revelation_intemporel_sombre` ;
5. `05` et `05b_intemporel_polaroid_085` (clair, sombre) ;
6. `06_hero_epure_temoin` et `06b_hero_epure_dezoom_086` ;
7. `07_P1_mobile_master_vs_runtime` et `07_P1_desktop_master_vs_runtime`
   (master / runtime / superposition 50/50).

Méthode :

- Copie jetable du commit (`git archive`) et page de capture de développement
  qui passe les deux collections aux composants.
- Aucune protection n'a été modifiée, même dans la copie. Rien n'a été
  commité et la photo témoin n'a jamais été déposée dans le dépôt.
- Zéro erreur console sur les 17 captures.

## 8. Qualifié maintenant / dépendant de lots futurs

**Pleinement qualifié en local :**

- double cadrage et planchers ;
- marge Polaroid ;
- Hero Épure Mobile et Desktop contre P1 ;
- sélection et révélation ;
- ordre de confirmation ;
- « Changer de style » et annulation sans écriture ;
- mécanisme de comparaison ;
- persistance et transfert invité ;
- migration additive et banc SQL.

**Dérogation V3 démontrée :**

- les anciens brouillons restent lisibles ;
- les deux cadrages persistent (TS et SQL §13-L2.2b) ;
- le transfert vers l'espace authentifié est exact (média réel réservé,
  cadrages stockés à l'identique, collection inchangée).

**Dépendant de lots futurs :**

- Renderers Épure des autres rubriques (L3+). Sans eux, Épure ne peut pas
  s'ouvrir (garantie 5) et la comparaison complète répond `unavailable`. En
  production, sélection, « Changer de style » et comparaison restent donc
  invisibles : Intemporel est seul offert et l'écran historique est inchangé.
- Maquette PO de la sélection, non reçue : composants Builder existants
  utilisés, à réaligner à réception.
- Ouverture d'Épure aux familles : changement de code revu, hors L2.

## 9. Anomalies et points d'attention

- Les photos plus étroites que la fenêtre ne peuvent pas dézoomer (aucune
  bande latérale), conformément à l'arbitrage.
- Les vignettes de l'espace famille gardent le profil de couverture
  (choix délibéré).
- « Choisir cette collection » ouvre T08 sur la collection stockée ; la
  famille rebascule d'un clic. Amélioration possible : préouvrir sur la
  collection comparée.
- Intégration : la migration est datée `20261215090000` sur la base
  `2e3767d`. Si `main` porte désormais des migrations plus récentes (86/87
  installées par Chef 15), l'horodatage devra être revu à l'intégration (par
  un nouveau fichier, jamais par édition).

## 10. Interdictions respectées

- Aucun accès aux projets Supabase distants (A et B) ; aucune migration ni
  aucun SQL distant. Seul le banc PostgreSQL local et jetable a été utilisé.
- Aucun push, aucune PR, aucune fusion. La branche n'a pas d'amont.
- Aucun Deploy Preview ni déploiement Netlify.
- Protections temporaires inchangées : `COLLECTIONS.epure.openToFamilies =
  false`, `COLLECTION_ACCEPTANCE_OWNER_IDS = []`.
- Aucune interférence avec SYNC-02-C.
- Zones protégées : aucune suppression sous `public/assets` ni `assets`
  (ajouts seulement), aucune migration existante éditée, `supabase/checks`
  intact.
- Aucun `reset --hard`, aucun `clean -fdx`, aucun force-push.
- Aucun secret ajouté.
- Chaque résultat cité ici a été réellement exécuté.

---

## Addendum — Mission 13-L2-R1 — Finalisation du parcours multicollection

Branche locale `opus/chef13-l2-parcours-multicollection`, partie de
`8a08b94bc3115b6db86b1b67c96d4f1b15557a73`.

**SHA final : `71d338374a5dbf061e1486db348ca7312564f482`** (commit local unique
« 13-L2-R1 », arbre propre).

Aucun push, aucune PR, aucune migration distante, aucune fusion, aucun
déploiement. Protections Épure inchangées : `openToFamilies: false`,
`COLLECTION_ACCEPTANCE_OWNER_IDS = []`.

### 1. Sélecteur des collections

La maquette validée sert de référence artistique. Elle n'est pas intégrée
comme image. Les cartes existantes du Builder sont conservées, et chacune
reçoit en tête une illustration recadrée dans le décor Studio de sa
collection (pixels repris tels quels) :

- **Intemporel** : bande basse du Master mobile clair : papier ancien,
  feuillages, sceau de cire.
- **Épure** : papier blanc texturé et Line Art mobile : branche bleu
  pétrole et terracotta, colombe.

Ressources ajoutées, sans aucune suppression :

- 4 fichiers `public/assets/builder/collections/collection-card-*.{avif,jpg}` ;
- leurs copies empreintées ;
- `DECOR_FINGERPRINTS` passe de 24 à 28 entrées.

Égalité visuelle :

- même cadre d'illustration (941/360 en mobile, 941/420 en Desktop) ;
- hauteurs de carte mesurées identiques : 300 px en mobile, 323 px en Desktop.

Conservés :

- les textes, les indicateurs « Clair et sombre » / « Clair » ;
- le bouton « Découvrir mon hommage », désactivé tant que rien n'est choisi ;
- aucune présélection ;
- aucun Hero personnalisé dévoilé.

Le clic sur l'illustration sélectionne la carte (vérifié dans le navigateur).

### 2. « Choisir cette collection » depuis la comparaison

T08 s'ouvre directement sur la collection que la famille vient de découvrir.
Il n'y a plus de retour sur l'ancienne collection.

L'URL `&collection=<id>` est une indication d'affichage seule, validée côté
serveur :

- seulement pour la révision de T08 ouverte depuis l'aperçu ;
- seulement vers l'autre collection offerte ;
- ignorée avant la première confirmation de T08 ;
- ignorée quand une seule collection est offerte.

« Confirmer ce style » reste nécessaire pour écrire. « Annuler » repart sans
aucune écriture.

### 3. Périmètre gelé

Non modifiés : les Masters, les Heroes, le double cadrage, les limites de
dézoom et les règles de persistance.

### 4. Contrôles (réellement exécutés, sur l'état commité)

| Commande | Résultat |
|---|---|
| `npm ci` | 0 |
| `npm run lint` | 0 — 3 avertissements, tous préexistants (`flow-state.test.ts`, `album-mobile-layout.ts`) |
| `npm test` | 0 — 429 fichiers ; 7705 tests passés, 2 ignorés |
| `npx next typegen` | 0 |
| `npx tsc --noEmit` | 0 |
| `npm run build` | 0 |

Tests ajoutés :

- 5 cas T08 :
  - ouverture directe sur la collection choisie ;
  - confirmation qui écrit la collection ;
  - « Annuler » sans écriture ;
  - indication ignorée avant confirmation et avec une seule collection ;
  - illustrations empreintées.
- 2 cas `AdoptCollectionLink` (URL avec et sans collection) ;
- la garde serveur dans `page.test.tsx` ;
- le contrôle des empreintes, porté à 28.

### 5. Captures R1

Mobile 390 et Desktop 1440, facteur 2, 0 erreur console. Elles ont été
prises sur une copie jetable : les protections n'ont pas été modifiées, même
dans la copie. La photo témoin du PO n'a jamais été déposée dans le dépôt.

| Fichier | Contenu |
|---|---|
| `R1_01_selecteur_*` | sélecteur finalisé, aucune présélection |
| `R1_01_selecteur_ecran_*` | premier écran visible |
| `R1_02_selecteur_epure_choisie_*` | carte Épure sélectionnée, bouton actif |
| `R1_03_choisir_cette_collection_epure_*` | T08 ouvert directement sur Épure, avec « Confirmer ce style » et « Annuler » |

Le bouton rond « N » visible en bas à gauche est l'indicateur de `next dev`.
Il n'apparaît pas en production.

Les captures L2 antérieures (`L2/`) précèdent la finalisation des cartes du
sélecteur.
