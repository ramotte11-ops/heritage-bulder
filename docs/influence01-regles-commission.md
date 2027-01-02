# INFLUENCE-01 — Règles de commission et d'attribution

Règles réellement appliquées par
`supabase/migrations/20270103100000_chef10_influence01_partner_functions.sql`,
après les arbitrages PO INF-A01 à INF-A07. Elles ne valent ni avis juridique
ni avis fiscal.

## 1. Le calcul

| Étape | Franchise en base (envisagée) | TVA à 20 % |
| --- | --- | --- |
| Hommage Premium | 119,00 € | 119,00 € |
| Remise du partenaire (10 %) | − 11,90 € | − 11,90 € |
| **Encaissé** | **107,10 €** | **107,10 €** |
| TVA | 0,00 € | 17,85 € |
| Base de commission | 107,10 € | 89,25 € |
| **Commission (20 %)** | **21,42 €** | **17,85 €** |
| Reste avant frais Stripe, cotisations et charges | 85,68 € | 71,40 € hors TVA |

```text
net encaissé = encaissé − remboursements réussis − contestations perdues
base         = net encaissé, TVA retirée s'il y en a une
commission   = arrondi au centime (base × taux figé sur la vente)
```

- Les taux 10 % et 20 % sont des valeurs proposées, modifiables dans les
  réglages puis pour chaque partenaire.
- Si Stripe rapporte une taxe sur le paiement, c'est elle qui sert.
- Les frais Stripe ne sont pas déduits.

### Le régime de TVA (INF-A01)

| État | Effet |
| --- | --- |
| Franchise **préparée** | Affichée comme « envisagée ». N'autorise rien |
| Confirmation enregistrée (taux, date, auteur, document) | Ouvre l'activation des partenaires |
| Aucune confirmation | Activation refusée **par la base**, pas seulement par l'écran |
| Nouveau régime | Nouvelle confirmation dans les réglages, sans développement ; ventes suivantes seulement |

Chaque vente fige son taux **et** la confirmation qui le fonde. Une
confirmation ne se modifie ni ne se supprime. Aucun recalcul rétroactif.

### La TVA du partenaire (INF-A07)

**La commission est une enveloppe globale.** Elle est le montant total dû au
partenaire, sa TVA éventuelle comprise. HERITAGE ne paie jamais de TVA en plus.

| Pour 107,10 € encaissés, HERITAGE en franchise | Partenaire sans TVA | Partenaire à 20 % |
| --- | --- | --- |
| Rémunération hors TVA | 21,42 € | 17,85 € |
| TVA du partenaire | 0,00 € | 3,57 € |
| **Total dû** | **21,42 €** | **21,42 €** |
| Reste à HERITAGE, avant frais Stripe, cotisations et charges | 85,68 € | 85,68 € |

```text
total dû            = commission (inchangée)
rémunération hors TVA = arrondi au centime (total dû ÷ 1,20)
TVA du partenaire   = total dû − rémunération hors TVA
```

**Deux TVA différentes, à ne jamais confondre :**

| | TVA des ventes HERITAGE | TVA du partenaire |
| --- | --- | --- |
| Porte sur | L'Hommage Premium vendu à la famille | Le service rendu par le partenaire |
| Dépend de | Régime de HERITAGE, réglages du programme | Régime du partenaire, visible sur sa facture |
| Effet | Fixe la **base** de la commission | **Aucun** sur le montant versé |

Le programme respecte déjà cette règle : il ne connaît qu'un seul montant,
celui de la commission, et refuse tout virement différent. Le seuil de 50 €, les
régularisations et les soldes portent sur ce même total. La répartition entre
hors TVA et TVA figure sur la **facture du partenaire**, pas dans HERITAGE.

La coïncidence de 17,85 € est fortuite : c'est ici la rémunération hors TVA du
partenaire ; plus haut, la commission totale si HERITAGE est à 20 %. Dans ce
second cas, un partenaire à 20 % facturerait 14,88 € + 2,97 € = 17,85 €.

## 2. À qui revient une vente

La preuve est le **code promotionnel réellement appliqué au paiement**, relu
chez Stripe et figé sur la commande. Jamais le navigateur, jamais une visite.

| Situation | Règle |
| --- | --- |
| Une vente | Un seul code, une seule remise, un seul partenaire |
| Lien suivi | Le code est proposé, visible, et peut être retiré par la famille |
| Lien puis autre lien | Le plus récent |
| Lien et code saisi | **Le code confirmé par la famille l'emporte**, même si un lien est suivi ensuite |
| Code retiré | Plus aucun partenaire |
| Code saisi sur la page Stripe | Même attribution |
| Code invalide ou fermé | Refusé ; plein tarif montré ; rien n'est engagé sans nouvelle confirmation |
| Changement de taux | Nouvelle version, pour les ventes suivantes seulement |
| Le partenaire achète pour lui-même | Signalé à la PO, jamais validé automatiquement |

### Quatre durées à ne pas confondre (INF-A06)

| Durée | Règle |
| --- | --- |
| Conservation du code | **90 jours**, réglable. Lien : depuis le clic « Commencer avec cette remise ». Code saisi : depuis sa confirmation. Rattacher un lien à un hommage **ne prolonge pas** son délai |
| Validité du code | Tant que le partenaire est actif. Code fermé : aucune nouvelle remise, même s'il est encore conservé |
| Partenariat | Jusqu'à suspension ou fin. Les ventes acquises restent dues |
| Commande engagée | Une session de paiement déjà ouverte garde ses conditions figées ; la commission est due |

L'association suit l'hommage enregistré : elle est retrouvée à la reprise du
projet, à la connexion et sur un autre appareil.

## 3. Cycle de vie

| Statut | Sens | Payable |
| --- | --- | --- |
| En attente | Paiement vérifié **et** Premium accordé ; échéance non atteinte, ou vente retenue | Non |
| Validée | À l'échéance, ou par décision motivée de la PO | Oui |
| Versée | Rattachée à un virement enregistré | Déjà payée |
| À régulariser | Versée, puis la vente a changé | Déduite du prochain versement |
| Annulée | Vente remboursée, perdue ou écartée | Non |

### Validation automatique (INF-A02)

Trente jours après l'encaissement confirmé. L'échéance est fixée sur la vente :
changer le délai ne concerne que les ventes suivantes.

| Situation à l'échéance | Effet |
| --- | --- |
| Paiement non confirmé, Premium refusé, paiement en double | Aucune commission n'existe |
| Remboursement en cours, contestation en cours | Attend ; reprend seule dès le règlement. **Ne peut pas être forcée** |
| Anomalie commerciale ouverte, incohérence financière | Attend ; levée par sa résolution, ou par une décision motivée |
| Remboursement partiel | Commission recalculée, puis validée |
| Achat du partenaire lui-même | Attend une décision de la PO |
| Vente écartée | Jamais validée |

La validation est faite vente par vente par la tâche existante
`commerce-reconcile`. Une interruption ne perd rien ; le passage suivant
rattrape le retard, même ancien. Chaque validation garde sa date, son origine
(échéance ou décision) et son motif. **Valider n'est jamais verser.**

### Après un événement

| Événement | Effet |
| --- | --- |
| Session ouverte, échec, abandon | Aucune commission |
| Webhook rejoué | Aucun effet : la cible est la même |
| Encaissement en trop sur une commande | N'augmente jamais la commission |
| Contestation gagnée / perdue | De nouveau due / ramenée à 0 |
| Remboursement après validation ou versement | Le versement **reste visible** ; la différence est déduite ensuite |

Le journal est en ajout seul. Le calcul vise un **montant cible** et n'inscrit
que la différence : une répétition ne crée jamais de doublon.

## 4. Versements (INF-A03)

- Virement fait à la main, dans la banque, une fois par mois. HERITAGE n'envoie
  rien.
- Seules les commissions **validées et dues** sont payables.
- Seuil de **50 €**, réglable, apprécié **après** déduction des
  régularisations. En dessous : refusé par la base, solde reporté sans perte.
- **Fin de partenariat** : tout solde positif est payable, sans seuil.
- Le montant saisi doit être exactement celui des commissions choisies.
- Double saisie bloquée quatre fois : même demande, même référence, même
  commission, contrainte d'unicité en base.
- Une erreur de saisie s'annule avec un motif. La ligne n'est jamais effacée.

## 5. Solde négatif (INF-A05)

- Il naît d'un remboursement postérieur au versement. Il est conservé et
  **déduit des commissions suivantes**, automatiquement.
- En fin de partenariat, il reste affiché et récupérable. Aucun prélèvement.
- Deux opérations exceptionnelles, toujours sur le solde entier et avec un
  motif : **renonciation** de la PO, ou **somme rendue** par le partenaire.
  Elles ajoutent une écriture ; rien n'est effacé.
- Si la vente redevient due ensuite (contestation gagnée), la renonciation
  devenue sans objet est reprise : la même somme n'est pas accordée deux fois.

## 6. Partenaires professionnels (INF-A04)

L'activation exige : nom ou raison sociale, SIRET (ou numéro étranger), adresse
de facturation, **et** la confirmation manuelle de la PO, datée et motivée. La
clé du SIRET est contrôlée contre les fautes de frappe ; elle ne prouve pas que
l'entreprise existe. Un changement d'identité retire la vérification : le code
actif continue, une nouvelle activation est refusée.

Aucune pièce personnelle, aucune coordonnée bancaire, aucun service payant.

## 7. Données personnelles

**Le partenaire voit** : une référence propre au programme (`HH-…`), le jour de
la vente, le montant retenu, le taux, la commission, le statut et sa raison,
ses versements. **Jamais** : nom, adresse, photo, hommage, identifiant de
commande ou de paiement, donnée culturelle ou religieuse, motif interne.

| Donnée | Contenu | Durée |
| --- | --- | --- |
| Cookie `heritage_partner_code` | Le code public et son dernier jour | 90 jours, ou dès « Retirer ce code » |
| Code retenu pour un hommage | Code, origine (lien ou saisi), échéance | 90 jours au plus, puis effacé |
| Session de connexion partenaire | Session du site | Jusqu'à déconnexion ou retrait |

Aucune visite n'est comptée ni montrée. Le cookie n'est **pas** écrit à
l'ouverture du lien, seulement au clic « Commencer avec cette remise ». Un
lien « Commencer sans garder ce code » permet de refuser aussi simplement.
Les traceurs d'affiliation ne sont pas exemptés de consentement : la CNIL
l'indique et le Conseil d'État l'a confirmé
([8 avril 2022, n° 452668](https://www.conseil-etat.fr/fr/arianeweb/CE/decision/2022-04-08/452668)).
Le mécanisme retenu est donc un choix explicite et informé. **La durée de
90 jours et ce mécanisme restent à faire valider**, puis à décrire dans la
politique de confidentialité.

## 8. Après une restauration

Ordre inchangé : droits Premium (S2), opérations commerciales (Stripe), puis
commissions. Le journal Premium ne reçoit **aucune** donnée de partenariat.

| Donnée postérieure à la sauvegarde | Reprise |
| --- | --- |
| Commissions, remboursements, contestations d'une commande **présente** dans la sauvegarde | **Automatique**, depuis les paiements relus chez Stripe |
| Commission d'une commande **créée après** la sauvegarde | **Pas automatique** : la commande n'existe plus dans HERITAGE, son paiement est signalé comme orphelin. Preuve chez Stripe ; voir l'[annexe COR-03](influence01-annexe-cor03.md#5-dépendance-à-arbitrer-dans-cor-03) |
| Échéances et validations à trente jours | **Automatique**, recalculées depuis la date d'encaissement |
| Partenaire ou taux créés après la sauvegarde | **Preuves commerciales** : le coupon Stripe porte l'identifiant du partenaire, celui des conditions et le taux. Fiche à ressaisir ; ventes à examiner |
| Versements | **Preuve externe** : relevé bancaire. Ressaisie prévue |
| Confirmation fiscale, vérification professionnelle, renonciations, ventes écartées | **Preuve externe** : à réenregistrer depuis les documents d'origine |

**Le risque.** Un virement parti après la sauvegarde disparaît de la base. Les
commissions présentes dans la sauvegarde, elles, paraissent toujours dues.

**La protection.** Deux barrières indépendantes :

1. **Versements suspendus.** La procédure Chef 11 impose un nouvel identifiant
   d'incident, conservé hors de la base. Une base restaurée ne peut pas
   contenir l'autorisation de cet incident. Tout versement est donc refusé, par
   la base elle-même, jusqu'à ce que la PO compare avec son relevé bancaire et
   le confirme.
2. **Relevé bancaire à chaque versement.** Avant d'enregistrer, la PO confirme
   que le dernier virement affiché est bien le dernier de son relevé. Cette
   barrière couvre aussi une restauration faite hors procédure.

**Limite.** Si un changement de régime de TVA a été confirmé après la
sauvegarde, les ventes reprises avant sa réinscription gardent l'ancien régime.
Réinscrire la confirmation d'abord, puis comparer avec le dernier export.

« Ressaisir un ancien virement » reste possible pendant la suspension. La base
refuse un montant que les ventes choisies ne peuvent pas expliquer. Une vente
remboursée depuis devient une déduction : le compte redevient identique.
