# Mission 13-B.02 — persistance de l'identité artistique

Statut : qualifié en local. Migration **non appliquée**, aucune identité culturelle
ouverte aux familles.

## 1. Le choix

Une identité artistique est enregistrée par deux valeurs :

| Valeur | Colonne | Contenu |
|---|---|---|
| Collection | `memorials.skin_id` (inchangée) | `intemporel` ou `epure` |
| Univers | `memorials.artistic_universe` (nouvelle) | `musulman`, `juif`, `chretien`, `indien`, `africain`, ou `NULL` pour l'universel |

L'ambiance reste dans `skin_variant`. La copie publiée
(`memorial_published_snapshots`) porte sa propre colonne `artistic_universe`.

**Pourquoi une colonne, et non de nouvelles valeurs de `skin_id`.** `skin_id` est lu
par les offrandes, la remise en ligne, la conversion Premium et le journal Premium,
qui testent tous `intemporel` ou `epure`. Y ajouter des cultures aurait obligé à
modifier des contrats commerciaux protégés. L'univers est à côté : aucun module
commercial ne le lit (vérifié par test).

**Conséquences**
- `NULL` décrit déjà exactement tous les hommages existants : aucune reprise de
  données, aucune ligne écrite par la migration.
- `skin_id = 'musulman' | 'juif' | 'hindou'` reste l'offre historique. La base
  interdit d'y associer un univers. Aucune conversion, dans aucun sens.
- Les huit identités encore à fabriquer dans ces cinq univers ne demanderont plus de
  migration. Un univers supplémentaire, si.

## 2. La migration

`supabase/migrations/20261226120000_chef13_b02_artistic_identity.sql`

| Objet | Rôle |
|---|---|
| 2 colonnes facultatives, 2 contraintes | valeurs permises, collections seulement |
| `seed_published_artistic_universe_v1` (déclencheur) | la première publication copie l'univers |
| `forget_artistic_universe_v1` (déclencheur) | la suppression définitive l'efface : il peut révéler une conviction religieuse |
| `commit_memorial_artistic_identity_v1` | seule écriture du choix (UX-H l'appelle aussi avec le contenu : `chef13-a-ux-h-confirmation-atomique.md`) |
| `begin_guest_draft_transfer_v3` | v2 inchangée, puis l'univers |
| `commit_memorial_publication_v5` | contrôle de l'univers, puis v4 inchangée |
| `read_public_memorial_v1`, `read_memorial_republication_v1`, `commit_memorial_republication_v1` | redéfinies : seules les lignes de l'univers changent |

Toutes sont exécutables par `service_role` seul.

**Ordre : la migration d'abord, le code ensuite.** Le code actuel de `main`
fonctionne sur la base migrée. L'inverse est faux : sans la colonne, le Builder et
la publication échouent.

**Retour arrière** : `supabase/rollbacks/…down.sql`, après retour du code. Refusé
dès qu'un univers est enregistré. Il doit précéder un éventuel retour de 13-L1.
Contrôles avant et après : `supabase/verifications/chef13_b02_preflight.sql` et
`chef13_b02_postflight.sql` (lecture seule).

## 3. Contrat de persistance

1. **Rien n'est écrit pendant un essai.** L'essai est une valeur en mémoire.
2. **Une confirmation écrit les trois valeurs ensemble ou aucune**, si la base
   contient encore ce que l'écran affichait. Sinon : `conflict`.
3. **Le serveur décide.** `canUseArtisticIdentity` exige une identité ouverte et une
   collection permise. Un choix fermé est refusé, y compris pour un appel direct.
4. **Ni contenu, ni photo, ni cadrage, ni droit n'est touché.**
5. **Après publication, le choix reste privé** jusqu'à une republication volontaire.
   Retrait et remise en ligne rendent l'identité publiée.
6. **L'identité publiée est celle de l'aperçu confirmé** : elle entre dans
   l'empreinte. Une empreinte universelle est inchangée.
7. **Maintenir n'est jamais refusé.** Une identité déjà publiée reste affichée et
   republiable même si elle est fermée ensuite. Seul un nouveau choix est contrôlé.
8. **Jamais de Hero de remplacement.** Un univers inconnu ou non fabriqué rend
   l'hommage indisponible, au lieu d'en montrer un autre.
9. **L'ambiance de la famille est gardée** quand l'identité n'en propose qu'une, et
   retrouvée au retour.

## 4. Contrat de raccordement UX-H (Chef 13-A)

Les interfaces 13-B.01 restent valables (catalogue, vignettes, `ArtisticHero`,
essai). S'ajoutent :

| Besoin | Interface |
|---|---|
| Départ de l'essai | `startArtisticTrial({ skin, artisticUniverse, skinVariant })`, lus dans `resumed.memorial` ou le brouillon invité |
| Confirmation | `resolveArtisticConfirmation(trial)` rend `{ status: "confirmable", skin, artisticUniverse, skinVariant }` |
| Enregistrer, famille connectée | `saveArtisticIdentityAction(memorialId, trial.stored, { skin, artisticUniverse, skinVariant })` |
| Enregistrer, brouillon invité | `completeGuestHeroReveal(options, skinVariant, revision, { skinId, artisticUniverse, cropsBySkin? })` |

Réponses de l'action : `saved`, ou `conflict` (proposer de recharger). Tout autre
refus rejette.

Ce qui est déjà raccordé, sans rien à écrire : reprise du Builder, écran de
révélation (T08), aperçu, publication, republication, page publique, transfert du
brouillon invité.

À savoir :
- **L'écran T08 affiche l'identité enregistrée mais ne permet pas d'en changer
  l'univers.** C'est le rôle de la galerie. Tant que la seconde collection du même
  univers n'est pas ouverte, « Changer de style » n'est pas proposé.
- **Prévoir « Ajuster la photo » à côté de l'essai.** Voir § 5.
- L'action n'écrit pas les cadrages. En arrivant pour la première fois en Épure, le
  cadrage par défaut s'applique tant que la famille n'en a pas choisi un.
- Ouvrir une identité reste une décision du QG : `stage: "qualified"` **et**
  `validated: true` sur la calligraphie. Aucun autre changement.

## 5. Cas limites des compositions

Aucune géométrie modifiée. Quatorze rendus refaits (quatre maquettes, dix textes
longs) : 0 pixel d'écart avec 13-B.01.

| Cas | Constat |
|---|---|
| Sujet très bas, Épure Mobile, cadrage vertical en haut | le bas du visage passe sous l'ornement ; il est entier dans l'Épure universelle |
| Même photo, cadrage descendu | visage entier |
| Même photo, cadrage descendu et zoom 1,4 | visage entier et dégagé |
| Phrase longue, Épure Desktop (960 et 1280) | entière, aucun recouvrement |
| Mire à cercles | cercles ronds : aucun étirement |

Le recadrage existant suffit, donc aucune retouche n'est nécessaire. Mais une
famille passant de l'Épure universelle à la musulmane **peut** devoir ajuster une
photo dont le sujet est bas. L'écran de recadrage (T07) montre la fenêtre
universelle de la collection : le résultat exact se voit à la révélation.

## 6. Qualification

| Exigence | Preuve |
|---|---|
| Stockage, conflit, refus, course de deux confirmations | contrat PostgreSQL 13-B.02.2 et .4 |
| Copie publiée intacte avant republication | empreinte de la ligne identique, 13-B.02.3 |
| Publication, republication, retrait, remise en ligne | 13-B.02.2 et .3 |
| Gratuit, Premium, conversion | 13-B.02.3 : mêmes choix, droits identiques |
| Contenus, cadrages, médias, dates, droits | empreinte identique avant et après le choix |
| Hommages historiques | base arrêtée avant la migration : 9 hommages (publiés, retiré, brouillon, trois offres culturelles, supprimé), empreintes et lectures publiques identiques |
| Aperçu = page publique | même HTML, `lib/memorial/artistic-persistence.test.tsx` |
| Heroes universels | assemblage strictement égal, sans propriété nouvelle |
| Identités fermées | pilotes et prévues refusées par l'action, le transfert et la publication |

Les tests de la chaîne complète simulent une ouverture, dans le test seulement.

### Résultats

| Contrôle | Résultat |
|---|---|
| `npm ci`, lint, typegen, `tsc --noEmit`, build | sortie 0 (lint : 0 erreur, 7 avertissements déjà présents) |
| Tests complets, en deux moitiés | 8 660 réussis, 0 échec, 31 ignorés déclarés |
| Garde CI-01 `test-report-guard.mjs` | 0 anomalie |
| `npm run db:test` | 2 856 réussis, 0 échec, dont 48 pour ce contrat |
| `premium-journal-integration.sh` | 33 réussis, 0 ignoré |
| Assets ou migrations de `main` supprimés ou modifiés | aucun |

Le banc 13-L1 `epure-rollback-s5-contract.sh` a été adapté : il retire d'abord
13-B.02, puisque les retours arrière se font du plus récent au plus ancien. Ses
propres contrôles sont inchangés.

### Les 31 tests ignorés par `npm test`

| Fichier | Nombre | Où ils sont exécutés |
|---|---|---|
| `lib/premium-journal/sql-integration.test.ts` | 16 | `premium-journal-integration.sh` |
| `lib/entitlement/hh1-redeem.test.ts` | 7 | `premium-journal-integration.sh` |
| `lib/entitlement/hh1-durability.test.ts` | 6 | `premium-journal-integration.sh` |
| `price-manager.reauthorization.test.ts` | 1 | jamais : relevé de preuves |
| `price-manager.transport.test.ts` | 1 | jamais : relevé de preuves |

Soit 29 tests PostgreSQL exécutés dans leur contrôle dédié et 2 relevés de preuves
maintenus, sans assertion. Le contrôle dédié affiche 33 car ces trois fichiers
contiennent aussi 4 tests sans base, déjà joués par `npm test`.

## 7. Réserves

- **Prérequis de fusion** : réception de UX-G en production.
- **Calligraphie** : relecture qualifiée puis validation PO. `validated` reste `false`.
- **Safari et appareils réels, non testés** (Chromium seulement) : iPhone et iPad en
  Safari, Safari macOS, un Android d'entrée de gamme. À y vérifier : fondus de
  masque Épure, coloration de la calligraphie, phrase longue, première image avant
  activation, passage portrait et paysage.
- **Page réelle** : la chaîne est prouvée par la base locale et par des tests
  séparément. Un parcours complet dans un navigateur relié à une base demande un
  environnement de recette avec la migration appliquée.
- **Journal Premium** : volontairement inchangé, il ne connaît pas l'univers. Un
  hommage reconstitué depuis ce seul journal reviendrait en universel.
- **Administration** : inchangée, elle n'affiche pas l'univers.
