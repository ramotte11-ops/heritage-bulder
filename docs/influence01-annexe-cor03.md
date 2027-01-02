# INFLUENCE-01 — Annexe de restauration pour COR-03

Destinataires : Chef 14 et Chef 15. Document autonome, 2 janvier 2027. Décrit ce
que COR-03 doit savoir du programme de partenariats. **Il ne modifie ni COR-03,
ni la garde Chef 11, ni le journal Premium (S2)**, et n'ajoute aucun journal.

## 0. Articulation avec la PR #211 (COR-03)

Lue le 2 janvier 2027 au soir, commit `dcd69eb0…`, encore en brouillon. **Aucune
modification demandée à COR-03.**

| Point | Constat |
| --- | --- |
| Migrations | COR-03 n'en ajoute **aucune** : aucune collision, ordre de fusion libre |
| Fusion des deux | Sans conflit ; 88 tests ciblés réussis ensemble, essai local |
| Sauvegarde des 13 tables | **Incluses d'office** : l'accès de lecture proposé lit toutes les tables. Aller-retour local : 193 lignes identiques, droits équivalents, RLS et déclencheurs rendus |
| Versements après restauration | Suspendus : COR-03 rend toujours les données à un projet **neuf**, avec un nouvel incident |
| Commandes postérieures à la sauvegarde | `rapprocher-stripe` les **nomme** (`commande_absente`) sans les recréer : c'est l'option B de la section 5 |

L'aller-retour a été fait avec `pg_dump` et le rôle de lecture de COR-03, pas avec
sa commande complète.

**Trois gestes à ajouter à la procédure COR-03 (§6)** si le programme est ouvert :

1. Entre ses étapes 6 et 10 : relever les `commande_absente` portant un code
   partenaire.
2. Après son étape 10, **avant** de rallumer `commerce-reconcile` : réinscrire une
   confirmation fiscale perdue.
3. Ensuite : étapes 6 à 11 de la section 6 ci-dessous.

## 1. L'essentiel

| Point | Réponse |
| --- | --- |
| Sauvegarde | Les 13 tables sont dans la sauvegarde quotidienne Supabase, sans dispositif propre |
| Les commissions reviennent-elles seules ? | **Oui si la commande revient. Non si la commande a été créée après la sauvegarde** |
| Risque principal | Payer deux fois un virement parti après la sauvegarde |
| Protection | Versements refusés par la base tant que le nouvel incident n'a pas été rapproché du relevé bancaire |
| Décision à confirmer | Traiter à la main les commandes postérieures à la sauvegarde (section 5) |

## 2. Inventaire des tables

Toutes dans `public`, sous RLS, sans politique ni droit client. Seules des
fonctions réservées au serveur y accèdent.

| Table | Contenu | Écriture | Dépend de |
| --- | --- | --- | --- |
| `partner_settings` | Réglages, une ligne | Modifiable | — |
| `partner_vat_regimes` | Confirmations fiscales : taux, date, preuve | Ajout seul | — |
| `partners` | Fiche, identité professionnelle, vérification, statut | Modifiable | — |
| `partner_terms` | Conditions historiques : code, remise, taux, coupon et code Stripe | Taux et code figés | `partners` |
| `partner_invitations` | Empreinte du lien d'accès, échéance | Courte durée | `partners` |
| `partner_referrals` | Code retenu pour un hommage, 90 jours | Courte durée | `memorials` |
| `partner_sales` | Vente attribuée : taux, régime, montants, échéance, décisions | Conditions figées | **`commerce_orders`**, `partners`, `partner_terms`, `partner_vat_regimes` |
| `partner_commission_entries` | Journal des commissions, régularisations, renonciations | Ajout seul | `partner_sales`, `partners`, `partner_debt_settlements` |
| `partner_debt_settlements` | Décision sur un solde négatif | Ajout seul | `partners` |
| `partner_payouts` | Virements enregistrés | Annulation seule, motivée | `partners` |
| `partner_payout_items` | Écritures réglées par chaque virement | Libération seule | `partner_payouts`, `partner_commission_entries` |
| `partner_payout_clearances` | Rapprochement attesté, par incident | Ajout seul | Identifiant d'incident |
| `partner_sync_failures` | Ventes à recalculer | Technique | `commerce_orders` |

**Liens avec le commerce.** `partner_sales` et `partner_sync_failures` pointent
vers `commerce_orders` avec suppression interdite. Le calcul lit aussi
`commerce_payments` (encaissement principal) et `commerce_financial_objects`
(remboursements, contestations). Les codes autorisés sont inscrits dans
`commerce_authorized_promotions`.

**Conséquence pour une restauration partielle** : ces 13 tables et les tables
commerciales doivent provenir du **même point de sauvegarde**.

## 3. Ce qui revient, et comment

| Donnée | Dans la sauvegarde | Postérieure à la sauvegarde | Classe |
| --- | --- | --- | --- |
| Commission d'une commande **présente** | Oui | Recalculée | **Reconstructible**, automatique |
| Commission d'une commande **absente** | — | Rien, tant que la commande manque | **Vérifiable** dans Stripe |
| Remboursement, contestation | Oui | Relus chez Stripe, puis régularisation calculée | **Reconstructible**, automatique |
| Échéance et validation à 30 jours | Oui | Recalculées depuis la date d'encaissement | **Reconstructible**, automatique |
| Conditions et code d'un partenaire | Oui | Coupon Stripe : partenaire, version, taux | **Vérifiable** |
| Fiche, vérification professionnelle | Oui | À ressaisir depuis le contrat et l'Annuaire des Entreprises | **Vérifiable** |
| Confirmation fiscale | Oui | À réinscrire depuis le document d'origine | **Vérifiable** |
| Virement | Oui | À ressaisir depuis le relevé bancaire | **Vérifiable** |
| Renonciation, vente écartée, validation manuelle | Oui | Motif perdu, sauf export ou note conservés hors base | **Non reconstructible** sans trace externe |
| Accès à l'espace | Oui | Nouvelle invitation | Sans enjeu financier |
| Code retenu par une famille | Oui | À ressaisir par la famille | **Non reconstructible**, sans enjeu financier |
| Journal d'audit des décisions | Oui | Perdu | **Non reconstructible** |

Classes demandées : *sauvegardé* (colonne 2), *reconstructible* (le programme le
refait seul), *vérifiable* (une preuve indépendante existe, une personne
ressaisit), *non reconstructible*.

## 4. Preuves indépendantes de la base

| Preuve | Où | Prouve |
| --- | --- | --- |
| Session et paiement Stripe | Stripe | Montant, date, commande, hommage, code appliqué |
| Coupon Stripe | Stripe, métadonnées `heritage_partner_terms`, `heritage_partner_id`, `heritage_commission_basis_points` | Partenaire, version des conditions, taux de commission ; remise sur le coupon |
| Relevé bancaire | Banque | Virements réels. **Seule preuve qui fasse foi** |
| Facture et contrat | Dossier de la fondatrice | Identité, conditions, montants payés |
| Export comptable | Fichier conservé hors de HERITAGE | État à la date d'export, rien après |
| Réponse de l'administration | Dossier de la fondatrice | Régime de TVA |
| Identifiant d'incident | Variable d'environnement, hors base (Chef 11) | Empêche une base restaurée de s'autoriser elle-même |

Le journal Premium (S2) ne contient **aucune** donnée de partenariat. Il rend les
droits des familles, pas les commandes.

## 5. Dépendance à arbitrer dans COR-03

**Constat, prouvé localement.** HERITAGE ne recrée pas une commande perdue. Si un
paiement porte sur une commande absente de la base, le moteur commercial répond
`unknown_order` et ouvre un incident `orphan_session`. C'est son comportement
actuel, non modifié.

Conséquences pour ces seules ventes :

- aucune commission n'est inventée, **et aucune n'est retrouvée** ;
- un virement qui payait à la fois une vente retrouvée et une vente perdue ne se
  ressaisit pas pour son total : la base refuse un montant inexpliqué.

| Option | Effet | Coût |
| --- | --- | --- |
| **A.** COR-03 rend la commande telle qu'elle était (même identifiant, même code) | Paiement relu, commission retrouvée **seule** ; prouvé localement | À chiffrer par COR-03 |
| **B.** Les ventes perdues se règlent hors programme, depuis Stripe | Calcul manuel, note au dossier, quelques ventes au plus | Aucun développement |

Recommandation : **B**, tant que le volume est faible (24 heures de ventes au plus
entre deux sauvegardes). C'est ce que COR-03 prévoit aujourd'hui. INFLUENCE-01
est compatible avec les deux.

## 6. Ordre de reprise

Site fermé, procédure Chef 11 en cours.

1. Nouvel identifiant d'incident, hors base. **Les versements se suspendent.**
2. Structure de la base : portée par la sauvegarde COR-03. Avec une sauvegarde
   Supabase plus ancienne, ajouter les migrations manquantes, jusqu'à la 110.
3. Registre des suppressions, puis droits Premium (S2, `recover`).
4. Libération Chef 11. Les paiements sont alors relus chez Stripe.
5. Si un régime de TVA avait changé après la sauvegarde : **réinscrire la
   confirmation avant l'étape 6**. Sinon les ventes reprises gardent l'ancien
   taux.
6. Administration › Partenaires › **Relire les ventes**. Recommencer jusqu'à ce
   qu'il ne reste aucune vente à mettre à jour.
7. Traiter les incidents `orphan_session` : option A ou B de la section 5.
8. Partenaire créé après la sauvegarde : désactiver d'abord son ancien code dans
   Stripe, sinon le même code est refusé (« déjà pris »). Ressaisir la fiche, la
   vérification, puis activer.
9. Ressaisir les virements manquants depuis le relevé bancaire.
10. Réinscrire renonciations et ventes écartées connues par ailleurs.
11. Confirmer et rouvrir les versements.

Entre les étapes 4 et 5, un paiement relu peut déjà recalculer une vente. Si
l'étape 5 est nécessaire, garder `commerce-reconcile` et le webhook éteints
jusqu'à elle ; COR-03 les rallume justement un par un. Ensuite, comparer les taux
avec le dernier export.

## 7. Protections

**Contre les doubles commissions**

- Une vente par commande, contrainte d'unicité en base.
- Le calcul vise un montant cible et n'inscrit que la différence : relire cent
  fois ne change rien.
- Une commission naît seulement d'un encaissement principal **et** d'un Premium
  accordé. Un paiement en double ne compte pas.

**Contre les doubles versements**

1. Base restaurée : tout versement refusé, **par la base**, jusqu'au
   rapprochement attesté de l'incident courant.
2. À chaque versement : comparaison avec le relevé bancaire, à confirmer.
3. Même demande, même référence ou même commission : refusées.
4. Un virement ressaisi sert les ventes concernées ; elles ne sont plus dues.

## 8. Conditions de réouverture des versements

| Condition | Contrôlée par |
| --- | --- |
| Identifiant d'incident posé | La base |
| Aucune vente en attente de recalcul | La base |
| Paiements orphelins examinés | **Une personne** (étape 7) |
| Tous les virements du relevé présents | **Une personne**, qui l'atteste par écrit |
| Régime de TVA et partenaires à jour | **Une personne** |

La base ne peut pas vérifier les trois dernières : elle ne voit pas la banque.

## 9. Limites connues

- Restauration hors procédure Chef 11 (même identifiant d'incident, même
  adresse) : seule la confirmation du relevé à chaque versement protège.
- Aucune restauration réelle n'a été faite. Tout ce qui précède est prouvé sur
  PostgreSQL jetable avec Stripe simulé.
- La relecture des paiements postérieurs dépend de Stripe (réserve H-INV,
  ouverte, chantier commerce).

## 10. Vérification rapide après restauration

Lecture seule, à exécuter par l'opérateur. Attendu : `0 | 0`, puis les soldes à
comparer au dernier export.

```sql
select (select count(*) from public.partner_sync_failures) || ' | ' ||
       (select count(*) from public.commerce_incidents
         where incident_type = 'orphan_session' and state in ('open', 'awaiting_po'));
```

Preuves : contrôles `INF-R`, `INF-T19` et `INF-20` de
`scripts/db/partner-program-contract.sql`.
