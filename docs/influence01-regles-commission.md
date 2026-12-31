# INFLUENCE-01 — Règles de commission et d'attribution

Règles réellement appliquées par
`supabase/migrations/20261231100000_chef10_influence01_partner_functions.sql`.
Elles ne valent ni avis juridique ni avis fiscal.

## 1. Le calcul

| Étape | Exemple de référence |
| --- | --- |
| Hommage Premium, TTC | 119,00 € |
| Remise du partenaire (10 %) | − 11,90 € |
| Encaissé, TTC | 107,10 € |
| Hors taxe (TVA à 20 %) | 89,25 € |
| **Commission (20 % du HT)** | **17,85 €** |
| Reste pour HERITAGE, HT, avant frais Stripe | 71,40 € |

```text
net TTC    = encaissé − remboursements réussis − contestations perdues
net HT     = net TTC, taxe retirée
commission = arrondi au centime (net HT × taux figé sur la vente)
```

- Les taux 10 % et 20 % sont des **valeurs proposées**, modifiables dans les
  réglages puis pour chaque partenaire. Aucun n'est inscrit dans le calcul.
- **Hors taxe.** Si Stripe rapporte une taxe sur le paiement, c'est elle qui
  sert. Sinon, le calcul emploie le régime de TVA **déclaré par la PO** dans les
  réglages, daté et figé sur la vente. Tant qu'aucun régime n'est déclaré,
  aucun code ne peut être activé : 20 % n'est jamais supposé.
- En franchise de TVA (0 %), la même vente donnerait 107,10 × 20 % = **21,42 €**.
- Les frais Stripe ne sont pas déduits.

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
| Reprise du projet, connexion, autre appareil | Le code est conservé avec l'hommage (90 jours, réglable) |
| Code saisi sur la page Stripe | Même attribution |
| Code invalide ou fermé | Refusé ; plein tarif montré ; rien n'est engagé sans nouvelle confirmation |
| Code fermé pendant un paiement déjà ouvert | La session ouverte garde ses conditions ; la commission est due |
| Changement de taux | Nouvelle version, pour les ventes suivantes seulement |
| Le partenaire achète pour lui-même | Signalé à la PO, jamais validé automatiquement |

## 3. Cycle de vie

| Statut | Sens | Payable |
| --- | --- | --- |
| En attente | Paiement vérifié **et** Premium accordé ; pas encore validée, ou vente contestée ou en cours de remboursement | Non |
| Validée | Validée par la PO, ou par le délai s'il est configuré | Oui |
| Versée | Rattachée à un virement enregistré | Déjà payée |
| À régulariser | Versée, puis la vente a changé | Déduite du prochain versement |
| Annulée | Vente remboursée, perdue ou écartée | Non |

| Événement | Effet |
| --- | --- |
| Session ouverte, échec, abandon | Aucune commission |
| Webhook rejoué | Aucun effet : la cible est la même |
| Paiement en double, Premium refusé | Aucune commission |
| Encaissement en trop sur une commande | N'augmente jamais la commission |
| Remboursement total | Commission ramenée à 0 |
| Remboursement partiel | Recalcul sur le net restant |
| Remboursement ou contestation en cours | Suspendue, montant inchangé |
| Contestation gagnée / perdue | De nouveau due / ramenée à 0 |
| Remboursement après versement | La commission versée **reste visible** ; la différence est déduite ensuite |
| Partenaire suspendu ou parti | Ses ventes acquises restent dues ; aucun droit Premium ne change |

Le journal est en ajout seul : une correction est une nouvelle ligne signée.
Le calcul vise un **montant cible** et n'inscrit que la différence. C'est ce
qui rend impossible un doublon par répétition.

**Validation.** Manuelle par défaut. Un délai automatique peut être réglé dans
« Réglages » ; aucun n'est imposé. Suggestion à arbitrer : 30 jours.

## 4. Versements

- Le virement est fait à la main, dans la banque. HERITAGE n'envoie rien.
- Le montant saisi doit être **exactement** celui des commissions choisies.
- Les régularisations du partenaire sont déduites d'office.
- Double saisie bloquée quatre fois : même demande, même référence, même
  commission, et contrainte d'unicité en base.
- Une erreur de saisie s'annule avec un motif. La ligne n'est jamais effacée.
- Un versement ne peut pas être négatif : le solde négatif est reporté.

## 5. Données personnelles

**Le partenaire voit** : une référence propre au programme (`HH-…`), le jour de
la vente, le montant HT retenu, le taux, la commission, le statut, ses
versements. **Jamais** : nom, adresse, photo, hommage, identifiant de commande
ou de paiement, donnée culturelle ou religieuse.

| Donnée | Contenu | Durée |
| --- | --- | --- |
| Cookie `heritage_partner_code` | Le code public, rien d'autre | 30 jours, ou dès que la famille clique « Retirer ce code » |
| Code retenu pour un hommage | Code, origine (lien ou saisi), échéance | 90 jours, réglable, puis effacé |
| Session de connexion partenaire | Session du site | Jusqu'à déconnexion ou retrait |

Aucune visite n'est comptée ni montrée. Le cookie n'est **pas** écrit à
l'ouverture du lien, seulement au clic « Commencer avec cette remise ». Un
lien « Commencer sans garder ce code » permet de refuser aussi simplement.
Les traceurs d'affiliation ne sont pas exemptés de consentement : la CNIL
l'indique et le Conseil d'État l'a confirmé
([8 avril 2022, n° 452668](https://www.conseil-etat.fr/fr/arianeweb/CE/decision/2022-04-08/452668)).
Le mécanisme retenu est donc un choix explicite et informé. **À faire
confirmer**, puis à décrire dans la politique de confidentialité.

## 6. Après une restauration : trois reprises distinctes

| Ce qui est repris | Source | Mécanisme |
| --- | --- | --- |
| Droits Premium | Journal S2 indépendant | Mécanisme S2 existant, **inchangé** |
| Opérations commerciales | Stripe | Rapprochement commerce existant, inchangé |
| Commissions | Commandes reconstituées + versions de conditions | Bouton « Relire les ventes » et tâche planifiée |

Ordre : droits, opérations, puis commissions. Le journal Premium ne reçoit
**aucune** donnée de partenariat.

Ce que la relecture **ne peut pas** deviner :

- les **versements** postérieurs à la sauvegarde : à ressaisir depuis le dernier
  export comptable et les relevés bancaires ;
- les **conditions** créées après la sauvegarde : le code existe chez Stripe,
  mais la base ne le connaît plus. La fiche est à ressaisir et les ventes
  concernées sont à examiner une à une ;
- les validations et ventes écartées postérieures : à redécider.
