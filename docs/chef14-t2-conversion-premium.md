# Chef 14 — 14-T2 — Conversion Premium commune

Mission 14-T2 du 16 décembre 2026 (GO PO, niveau 2). Base : `main`
`230f978166ca3845a21489a5ef8aadada6a3b21a` (89 migrations, T1 PR #161 compris).

Aucun travail T2 antérieur n'existait (ni branche, ni fichier) : tout est
construit sur les fondations T1, le moteur M1-A (`upgrade_memorial_access_v1`)
et le parcours historique `/activate`, sans second moteur.

## 1. Ce qui change

Un seul moteur côté hommage, `premium_conversion_core_v1`, appelé par :

| Circuit | Entrée | Référence d'idempotence |
| --- | --- | --- |
| Stripe Direct (119 € TTC) | `upgrade_memorial_access_v1` (contrat inchangé) | `direct_payment` + référence de commande |
| Administration | `upgrade_memorial_access_v1` | `admin` + référence |
| Carte cadeau payante, cadeau HERITAGE gratuit, lot professionnel, clé historique | `convert_memorial_with_activation_key_v1` | `activation_key` + `key:<droit>` |

Parcours famille :

- espace familial → carte de l'hommage → « J'ai une clé ou une carte cadeau » ;
- offre complète d'un hommage → lien vers la clé ;
- `/activate` → « Vous avez déjà un hommage gratuit ? » → `/owner/cle`
  (choix de l'hommage) → `/owner/hommages/<id>/cle`.

Écran : hommage ciblé (nom, photo si disponible), avantages Premium, prix
119 € TTC, « Reste à payer 0 € », ce qui arrivera à la publication, case de
confirmation explicite de l'hommage, résultat réel lu en base après
conversion, retour Builder ou espace familial. Premium déjà actif, clé
expirée, révoquée, déjà utilisée, hommage non récupérable, suppression en
cours, paiement Stripe en cours, adresse non vérifiée : refus **sans
consommer la clé**.

## 2. F1 — résolution

Le banc historique attendait qu'un gratuit publié dont la visibilité publique
était échue redevienne public **automatiquement** à la conversion. C'était le
comportement réel du moteur (`memorial_publicly_visible_v1` ne regarde plus
les échéances gratuites d'un hommage complet), contraire à A3.2.

Divergence **dans le moteur et dans le banc** :

- moteur : déclencheur commun `memorials_t2_conversion_continuity` (avis →
  complet, quel que soit le circuit). Un hommage publié, non retiré, dont
  la publication gratuite n'est plus due, reçoit à la conversion le retrait
  réversible 11-B (`voluntarily_withdrawn_at` = instant de conversion). Il
  reste privé ; la famille seule le remet en ligne avec la commande 11-B
  existante (`set_memorial_withdrawal_v1`). Brouillon reste brouillon,
  publié en ligne reste en ligne, retiré reste retiré ;
- banc : l'assertion F1 attend désormais « privé », puis la remise en ligne
  explicite par la famille.

Durée : jamais publié → dix ans à la première publication effective
(inchangé) ; déjà publié → dix ans à la conversion, **y compris** un hommage
hors ligne pendant une édition (`editing`), qui démarrait auparavant à sa
republication (écart A3 §7 corrigé). Dates historiques jamais recalculées,
dates identiques sur rejeu.

## 3. Contrat et validité des clés

119 € TTC, paiement unique, 10 années civiles, 500 photos hors Hero, 6 vidéos
/ 20 min : contrat Premium existant, non modifié. Validité HH1 : cadeau
gratuit 12 mois, carte payante et clé professionnelle 24 mois (politiques
T1) ; clés historiques : conditions d'origine (pas d'échéance ajoutée). Pas
de rétroactivité, pas de supplément.

## 4. Intégrité et concurrence

Ordre des verrous : `14102(droit)` → `entitlements` → `memorials` →
`14103(empreinte, T1)`. Stripe : `commerce_orders` → `memorials`, jamais de
clé : aucune inversion. Aucun appel fournisseur sous verrou SQL. Qualifié
par le banc (`scripts/db/premium-conversion-contract.sh`) : deux familles
une clé, deux clés un hommage, Stripe contre clé (dans les deux ordres,
paiement excédentaire tracé en incident `duplicate_payment`, session ouverte
marquée à expirer), conversion contre fermeture définitive, contre
révocation T1 réservée, réponse perdue et rejeu (même tentative → même
résultat, mêmes dates), clé refusée non consommée, quatre croisements
clé/Stripe sans interblocage.

Journal `heritage_hh1.consumptions` (ajout seul) : une clé → un hommage →
une tentative. Droit HH1 consommé → état `redeemed`, que T1 refuse ensuite
de révoquer, prolonger ou remplacer.

Médias : aucun fichier touché, aucune purge, aucune duplication, aucun
envoi Mux déclenché par la conversion.

## 5. Livraison base de données (projet B seulement)

| Élément | Valeur |
| --- | --- |
| Migration | `supabase/migrations/20261216090000_chef14_t2_premium_conversion.sql` |
| Identifiant | `20261216090000` (`chef14_t2_premium_conversion`) |
| SHA-256 | `cc78a206d4154fc875f683cd7257a2a7072e3d00619f441436ab154123a91a10` |
| Retour arrière | `supabase/rollbacks/20261216090000_chef14_t2_premium_conversion.down.sql` (`04b284d9…`) — refusé dès qu'une clé a été consommée |
| Blocs SQL Editor B | `supabase/installation/t2-sql-editor/` (générés, `--lot t2`) |
| Contrôles | `supabase/verifications/chef14_t2_preflight.sql`, `chef14_t2_postflight.sql` |
| Essai local des blocs | `bash scripts/db/test-t2-sql-editor-installation.sh` |

Compatibilité runtime publié : `upgrade_memorial_access_v1` garde signature,
sources et issues ; `lock_entitlement_memorial_for_deletion_v1` garde sa
signature ; les nouvelles fonctions ne sont appelées que par le nouveau code.
Seul changement observable pour le runtime publié : F1 (un gratuit échu
converti par Stripe reste privé). Le nouveau code sans la migration affiche
« service momentanément indisponible » sans rien consommer.

### Instructions PO (uniquement sur mission QG nommée)

1. Navigateur sur `supabase.com/dashboard/project/nudqzbdfnjzlnyffllgs/`
   (projet B). **Jamais le projet A.**
2. SQL Editor, requête vide : coller `00_etat_avant_installation.sql`, Run →
   uniquement OK. Puis `00b_test_transport.sql` → 1 OK. Puis
   `supabase/verifications/chef14_t2_preflight.sql` → 10 OK, 5 INFO.
   Noter les 5 INFO. Un seul ECHEC : STOP, copie au QG.
3. Coller `01_installation_20261216090000_chef14_t2_premium_conversion.sql`,
   Run → une ligne « OK — étape 1/1 ». Toute erreur « STOP » : rien n'a été
   modifié, ne pas relancer, copie au QG.
4. `chef14_t2_postflight.sql` → 39 OK, 5 INFO **identiques** au préflight ;
   puis `99_etat_apres_installation.sql` → uniquement OK.
5. Retour arrière : seulement sur décision QG, fichier `R1_…`.

## 6. Recette PO

Mécanismes existants, aucun verrou fonctionnel ajouté :

- clé réelle : administration → droit disponible → « Remplacer la clé »
  (clé affichée une fois). Hommage gratuit de test de la PO (adresse
  vérifiée) → espace familial → « J'ai une clé ou une carte cadeau » →
  vérification → confirmation → Premium actif, « Reste à payer 0 € » ;
- refus : ressaisir la même clé sur un autre hommage (refus, rien consommé),
  hommage déjà Premium, clé invalide ;
- F1 : hommage gratuit publié échu → après conversion il reste privé ;
  remise en ligne par la commande de visibilité existante ;
- Stripe : mode test uniquement, aucune transaction réelle.

Limites, dites franchement : la porte HH1 étant fermée en production, les
origines carte payante / cadeau gratuit / lot professionnel ne sont prouvées
que par le banc automatisé (substitut d'autorité T1, jamais présenté comme
garantie opérationnelle). La consommation n'est pas ancrée dans l'autorité
externe T1 (non intégrée au runtime) : une restauration de base antérieure à
une conversion pourrait perdre la trace de consommation (réserve T5-B). Pour
une recette de bout en bout sûre, limiter la recette à des clés émises pour
la recette et noter leur identifiant de droit.

## 7. Réserves

- Parcours clé en français seulement (lien de carte traduit).
- Un gratuit échu converti apparaît « retiré » dans l'espace familial
  jusqu'à la remise en ligne par la famille.
- L'offre (`offer_id`) d'une clé n'est pas rapprochée de la collection de
  l'hommage : la collection existante est conservée.
- `consumptions.memorial_id` est unique : T3 (renouvellement) devra
  l'assouplir par une nouvelle migration.
- Routes `/owner/cle` et `/owner/hommages/<id>/cle` actives dès le
  déploiement (pas de nouvel interrupteur, A07) : la PO décide du moment.
- Limitation de tentatives partagée avec `/activate` (vérification et
  confirmation comptent chacune).

## 8. Recommandation T3

Renouvellement : réutiliser `premium_conversion_core_v1` comme point d'entrée
unique (nouvelle source `renewal`), assouplir l'unicité hommage du journal,
ancrer le terme suivant sur `complete_until` (jamais sur la date du jour), et
intégrer l'autorité externe T1 au runtime avant toute ouverture commerciale
(réserve T5-B).
