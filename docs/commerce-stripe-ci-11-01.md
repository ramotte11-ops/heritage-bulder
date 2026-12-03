# CI-11-01 — commerce Stripe et contrat de suppression B.5 : statut (10-C.1-B)

**Statut : OUVERT.**

Les scénarios commerciaux sont préparés et verts sur le contrat de suppression **actuellement présent** dans ce dépôt (11-C : intention, puis confirmation). Le contrat B.5 du Chef 11 (préparer → fermer l'accès → reçu externe → finaliser) n'est **pas** intégré ici, conformément à la mission. Ses fonctions ne sont ni modifiées ni importées.

La consolidation de `scripts/db/test-local.sh` se fera à la recette commune.

## Point d'adaptation unique

`public.commerce_checkout_offerable_v1(p_environment, p_order_id)` est consultée par le serveur avant de remettre une adresse de paiement.

| Réponse | Cas |
|---|---|
| `offerable: false`, `memorial_closed` | Hommage supprimé ou archivé |
| `offerable: false`, `already_complete` | Hommage déjà complet |
| `offerable: false`, `deletion_pending` | Intention de suppression en cours |
| `offerable: false`, `incident_open` | Incident financier bloquant |
| `offerable: false`, `not_open` / `unknown_order` | Commande pas ouverte ou inconnue |
| `offerable: true` + adresse | Sinon |

Si l'adresse est refusée, `checkout-service.ts` expire la session chez Stripe.

À la recette commune, les états B.5 s'y brancheront **sans toucher aux fonctions du Chef 11**, de deux façons :
- « préparé » / « accès fermé » → `deletion_pending` ou `memorial_closed` ;
- les mêmes états → `closed` dans `claim_checkout_orders_for_reconcile_v1`, ce qui pose `must_expire`.

## Les 7 cas

Les contrôles sont imprimés par `scripts/db/commerce-e2e/run.ts`. Ils tournent sur la vraie base jetable, avec l'orchestration réelle et un Stripe simulé.

| # | Cas | Scénario actuel | Résultat vérifié | Adaptation B.5 attendue |
|---|---|---|---|---|
| 1 | Création admise avant la fermeture, encore en vol | Intention ouverte **pendant** l'appel de création (`during("createCheckoutSession")`) | URL jamais remise (`refused: deletion_pending`), session expirée chez Stripe, commande `expired / not_applicable` | « préparé » doit répondre non proposable |
| 2 | Session retrouvée après la fermeture | Création à réponse perdue, puis suppression définitive, puis rapprochement : l'inventaire retrouve la session | Session enregistrée, puis expirée chez Stripe au passage suivant (`must_expire`). Aucun droit, hommage toujours supprimé | « accès fermé » doit compter comme `closed` dans la revendication |
| 3 | Paiement pendant l'état préparé | Paiement alors qu'une intention de suppression est ouverte | **Contrat 11-C actuel (C3 accepté)** : droits accordés, l'intention périmée est refusée et doit être renouvelée | **Décision Chef 11 / PO** : avec B.5, un paiement pendant « préparé » devra-t-il être `held` ? `commerce_decide_grant_v1` lit déjà l'état de l'hommage ; la règle devra lire l'état B.5 |
| 4 | Paiement avant la finalisation du registre | Paiement capturé chez Stripe, hommage supprimé, puis notification traitée | `refused_deleted`, incident P1 `refund_full_payment`, argent inscrit, aucune résurrection | Aucune, si « finalisé » ⇒ `permanently_deleted_at` |
| 5 | Rejeu refusé après la fermeture | Création ambiguë, suppression, puis rapprochement | Aucun nouvel appel de création chez Stripe ; `begin_checkout_replay_v1` répond `replay_refused` | « accès fermé » doit fermer le rejeu (`replay_open = false`) |
| 6 | Traces financières conservées | Après le cas 4 | Commande, paiement et écriture comptable présents ; suppression de la commande refusée | Aucune |
| 7 | Aucune résurrection | Notification rejouée et rapprochement après suppression | Hommages toujours supprimés, niveau `avis`, aucun `access.upgraded`, aucun `granted` | Aucune |

S'y ajoutent :
- un contrôle de l'expiration concurrente d'un paiement sur un hommage fermé ;
- les contrôles SQL `C1B CI-11-01` de `commerce-contract.sh` : proposable ou non selon l'intention, la confirmation et l'hommage complet.

## Clarification Chef 10 (10-C.1-B-R1) — deux états à ne pas confondre

**A — Intention de suppression non finalisée.** C'est le contrat historique, vérifié par le cas 3 : un paiement qui gagne la course peut accorder les droits. L'intention devient périmée, et la famille doit la renouveler. L'implémentation actuelle applique ce contrat.

**B — Préparation durable de la fermeture définitive (B.5).** Contrat **cible**, non intégré dans cette mission :
- aucun droit Premium ne doit être accordé ;
- le paiement est conservé, rapproché et signalé pour remboursement **après validation PO** ;
- aucune résurrection.

Le cas 3 décrit l'état A et ne vaut pas pour l'état B.

Points d'adaptation pour B, sans modifier les contrats du Chef 11 ni intégrer B.5 ou B.6 ici :
- `commerce_checkout_offerable_v1` : non proposable. R1 assure que ce contrôle précède **toute** remise d'URL, réutilisation comprise.
- La revendication du rapprochement : `must_expire`.
- Le rejeu : fermé.
- `commerce_decide_grant_v1` : `held` ou refus avec incident de remboursement, comme le cas 4, sans droit.

**CI-11-01 reste ouverte.**

## À trancher à la recette commune

1. **Cas 3** : l'état A garde le contrat actuel. Pour l'état B, la cible (aucun droit, paiement conservé, remboursement après validation PO) reste à implémenter au branchement de B.5.
2. Lequel des états B.5 vaut fermeture pour `offerable`, pour la revendication (`must_expire`) et pour le rejeu.
3. Fusion des scénarios dans `test-local.sh` avec les suites B.5 et B.6.
